// Motor do WhatsApp, sem navegador: um processo por número, com o mesmo protocolo do ZapFast (whatsapp-rust).
// Conversa com o servidor por linhas JSON: pedidos na entrada ({"id":1,"op":"check","phone":"55..."}),
// respostas ({"id":1,"ok":...} ou {"id":1,"err":"..."}) e eventos ({"ev":"qr",...}) na saída.
// Uso: zapfuse-motor <arquivo da sessão .db>. Fecha quando a entrada fecha.
use std::collections::HashMap;
use std::io::{Cursor, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use image::DynamicImage;
use image::codecs::jpeg::JpegEncoder;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::watch;
use whatsapp_rust::download::MediaType;
use whatsapp_rust::media::{
    AudioOptions, DocumentOptions, ImageOptions, VideoOptions, audio_message, document_message,
    image_message, video_message,
};
use whatsapp_rust::prelude::*;
use whatsapp_rust::types::message::MessageInfo;
use whatsapp_rust::upload::UploadOptions;
use whatsapp_rust::wacore::store::DevicePropsOverride;
use whatsapp_rust::{ProfilePictureRequest, ProfilePictureTarget, ProfilePictureType};

use whatsapp_rust_tokio_transport::{BoxedStream, StreamDialer, TokioTransportError, TokioWebSocketTransportFactory};

mod extra;

type Res<T> = Result<T, String>;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn unhex(s: &str) -> Res<Vec<u8>> {
    if s.len() % 2 != 0 {
        return Err("hex inválido".into());
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(text_err)).collect()
}

// Avisos da biblioteca na saída de erros, sem números longos (os logs do servidor podem ser públicos). Só liga com MOTOR_LOG (ex.: debug).
struct Log;
impl log::Log for Log {
    fn enabled(&self, _: &log::Metadata) -> bool {
        true
    }
    fn log(&self, r: &log::Record) {
        let text = format!("[motor] {} {}: {}", r.level(), r.target(), r.args());
        let safe: Vec<String> = text
            .split_inclusive(|c: char| !c.is_ascii_digit())
            .map(|p| if p.chars().filter(char::is_ascii_digit).count() >= 6 { "<num> ".into() } else { p.to_owned() })
            .collect();
        eprintln!("{}", safe.concat());
    }
    fn flush(&self) {}
}

// Tenta todos os endereços do WhatsApp (o padrão da biblioteca só tenta o primeiro), com prazo curto em cada um.
struct Dialer;
#[async_trait::async_trait]
impl StreamDialer for Dialer {
    async fn dial(&self, host: &str, port: u16) -> Result<BoxedStream, TokioTransportError> {
        let mut last = std::io::Error::other("sem endereço");
        let mut addrs: Vec<_> = tokio::net::lookup_host((host, port)).await?.collect();
        addrs.sort_by_key(|a| a.is_ipv6());
        for a in addrs {
            match tokio::time::timeout(Duration::from_secs(6), tokio::net::TcpStream::connect(a)).await {
                Ok(Ok(s)) => return Ok(Box::new(s)),
                Ok(Err(e)) => last = e,
                Err(_) => last = std::io::ErrorKind::TimedOut.into(),
            }
        }
        Err(last.into())
    }
}

fn out(v: Value) {
    let mut o = std::io::stdout().lock();
    let _ = writeln!(o, "{v}");
    let _ = o.flush();
}
fn text_err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// Confirmações do servidor por id da mensagem. Podem chegar antes de o envio devolver o id.
struct Acks {
    seen: Mutex<HashMap<String, Option<String>>>,
    bump: watch::Sender<u64>,
}
impl Acks {
    fn add(&self, id: &str, error: Option<String>) {
        let mut seen = self.seen.lock().unwrap();
        if seen.len() > 1000 {
            seen.clear();
        }
        seen.insert(id.to_owned(), error);
        drop(seen);
        self.bump.send_modify(|n| *n += 1);
    }
    async fn wait(&self, id: &str) -> Res<()> {
        let mut rx = self.bump.subscribe();
        let wait = async {
            loop {
                if let Some(error) = self.seen.lock().unwrap().remove(id) {
                    return error;
                }
                if rx.changed().await.is_err() {
                    return Some("fechando".into());
                }
            }
        };
        match tokio::time::timeout(Duration::from_secs(60), wait).await {
            Err(_) => Err("sem_confirmacao".into()),
            Ok(Some(code)) => Err(format!("nack:{code}")),
            Ok(None) => Ok(()),
        }
    }
}

fn parse(s: &str) -> Option<Jid> {
    s.parse().ok()
}
// Só o número, sem o aparelho ("55119...:12" -> "55119...").
fn user(j: &Jid) -> String {
    j.user.split([':', '.']).next().unwrap_or("").to_owned()
}

// Telefone de um endereço (já é telefone, ou é um LID com telefone conhecido).
async fn phone_of(client: &Client, jid: &Jid) -> Option<String> {
    if jid.is_pn() {
        return Some(user(jid));
    }
    if !jid.is_lid() {
        return None;
    }
    let bare = Jid::lid(user(jid));
    let entry = client.get_lid_pn_entry(&bare).await.ok().flatten()?;
    Some(entry.phone_number.to_string())
}

// Tipo (nos nomes que o servidor já conhece) e texto curto de uma mensagem recebida.
fn kind_and_text(m: &wa::Message) -> Option<(&'static str, String)> {
    let b = m.get_base_message();
    if let Some(t) = b.text_content() {
        return Some(("chat", t.to_owned()));
    }
    if let Some(x) = b.image_message.as_option() {
        return Some(("image", x.caption.clone().unwrap_or_default()));
    }
    if let Some(x) = b.video_message.as_option() {
        return Some(("video", x.caption.clone().unwrap_or_default()));
    }
    if let Some(x) = b.document_message.as_option() {
        return Some(("document", x.caption.clone().unwrap_or_default()));
    }
    let kind = if b.audio_message.as_option().is_some() {
        "audio"
    } else if b.sticker_message.as_option().is_some() {
        "sticker"
    } else if b.location_message.as_option().is_some() {
        "location"
    } else if b.contact_message.as_option().is_some() {
        "vcard"
    } else {
        return None;
    };
    Some((kind, String::new()))
}

// ---- Caixa de entrada: toda mensagem (pessoas e grupos, recebida ou enviada) vira um evento "msg" ----
static MEDIA_DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
const MEDIA_MAX: u64 = 16 * 1024 * 1024;

// A mídia que uma mensagem carrega, com o tipo do arquivo.
fn media_of(m: &wa::Message) -> Option<(&dyn whatsapp_rust::download::Downloadable, String)> {
    let b = m.get_base_message();
    let (d, mime): (&dyn whatsapp_rust::download::Downloadable, Option<String>) = if let Some(x) = b.image_message.as_option() {
        (x, x.mimetype.clone())
    } else if let Some(x) = b.video_message.as_option().or(b.ptv_message.as_option()) {
        (x, x.mimetype.clone())
    } else if let Some(x) = b.audio_message.as_option() {
        (x, x.mimetype.clone())
    } else if let Some(x) = b.document_message.as_option() {
        (x, x.mimetype.clone())
    } else if let Some(x) = b.sticker_message.as_option() {
        (x, x.mimetype.clone())
    } else {
        return None;
    };
    Some((d, mime.unwrap_or_else(|| "application/octet-stream".into())))
}

async fn write_media(id: &str, bytes: Vec<u8>) -> Option<String> {
    let dir = MEDIA_DIR.get()?;
    let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric()).take(64).collect();
    let path = dir.join(&safe);
    let _ = tokio::fs::create_dir_all(dir).await;
    tokio::fs::write(&path, bytes).await.ok()?;
    Some(path.to_string_lossy().into_owned())
}

// Baixa a mídia de uma mensagem (até 16 MB) para a pasta da sessão. Devolve (arquivo, tipo).
async fn save_media(client: &Client, id: &str, m: &wa::Message) -> Option<(String, String)> {
    use whatsapp_rust::download::DownloadLimits;
    let (d, mime) = media_of(m)?;
    if d.file_length().unwrap_or(0) > MEDIA_MAX {
        return None;
    }
    let bytes = client.download(d, DownloadLimits::new(MEDIA_MAX + 1024 * 1024, MEDIA_MAX)).await.ok()?;
    Some((write_media(id, bytes).await?, mime))
}

// O que é preciso guardar para baixar a mídia depois (histórico, arquivo grande ou falha de internet).
fn media_ref(m: &wa::Message, jid: &str, who: Option<&str>) -> Option<Value> {
    let (d, mime) = media_of(m)?;
    let kind = match d.app_info() {
        MediaType::Image => "image",
        MediaType::Video => "video",
        MediaType::Audio => "audio",
        MediaType::Document => "document",
        MediaType::Sticker => "sticker",
        _ => return None,
    };
    Some(json!({"path": d.direct_path()?, "key": hex(d.media_key()?), "sha": hex(d.file_sha256()?), "enc": hex(d.file_enc_sha256()?), "len": d.file_length().unwrap_or(0), "mime": mime, "kind": kind, "jid": jid, "who": who}))
}

// Tenta os servidores que o WhatsApp indicou e, se não atenderem, os endereços padrão. Sem arquivo, devolve o motivo (a biblioteca já tira links e chaves do texto).
async fn from_servers(client: &Client, d: &whatsapp_rust::download::DownloadParams, limits: impl Fn() -> whatsapp_rust::download::DownloadLimits) -> (Option<Vec<u8>>, String) {
    use whatsapp_rust::download::{ClientDownloadError, MediaDownloader};
    const WAIT: Duration = Duration::from_secs(40);
    let first = match tokio::time::timeout(WAIT, client.download(d, limits())).await {
        Ok(Ok(b)) => return (Some(b), String::new()),
        Ok(Err(e @ ClientDownloadError::ReferenceRejected(_))) => return (None, format!("servidor: {e}")),
        Ok(Err(e)) => e.to_string(),
        Err(_) => "demorou demais".into(),
    };
    let plain = MediaDownloader::with_default_hosts(std::sync::Arc::new(whatsapp_rust::http::UreqHttpClient::new()), std::sync::Arc::new(whatsapp_rust::TokioRuntime));
    match tokio::time::timeout(WAIT, plain.download(d, limits())).await {
        Ok(Ok(b)) => (Some(b), String::new()),
        Ok(Err(e)) => (None, format!("servidor: {first}; padrão: {e}")),
        Err(_) => (None, format!("servidor: {first}; padrão: demorou demais")),
    }
}

// Baixa pela referência guardada. Se o WhatsApp já apagou o arquivo do servidor, pede ao celular para mandar de novo.
async fn fetch_media(client: &Client, id: &str, from_me: bool, r: &Value) -> Res<Value> {
    use whatsapp_rust::download::{DownloadLimits, DownloadParams};
    const MAX: u64 = 100 * 1024 * 1024;
    let get = |k: &str| r[k].as_str().unwrap_or("");
    let (key, sha, enc, len) = (unhex(get("key"))?, unhex(get("sha"))?, unhex(get("enc"))?, r["len"].as_u64().unwrap_or(0));
    let kind = || match get("kind") {
        "image" => MediaType::Image,
        "video" => MediaType::Video,
        "audio" => MediaType::Audio,
        "sticker" => MediaType::Sticker,
        _ => MediaType::Document,
    };
    if len > MAX {
        return Err("arquivo maior que 100 MB".into());
    }
    let limits = || DownloadLimits::new(MAX + 1024 * 1024, MAX);
    let first = DownloadParams::encrypted(get("path"), &key, &sha, &enc, len, kind()).map_err(text_err)?;
    let (bytes, why) = from_servers(client, &first, limits).await;
    let bytes = match bytes {
        Some(b) => b,
        None => {
            use whatsapp_rust::features::{MediaReuploadRequest, MediaRetryResult};
            let chat = parse(get("jid")).ok_or("conversa inválida")?;
            let who = parse(get("who"));
            let target = MessageRef::new(&chat, MessageId::new(id).map_err(text_err)?, who.as_ref(), from_me).map_err(text_err)?;
            let media_key: &[u8; 32] = key.as_slice().try_into().map_err(|_| "chave inválida")?;
            match client.media_reupload().request(&MediaReuploadRequest { target, media_key }).await.map_err(|e| format!("o celular não respondeu ({e}); {why}"))? {
                MediaRetryResult::Success { direct_path, .. } => {
                    let again = DownloadParams::reupload(direct_path, &key, &sha, len, kind()).map_err(text_err)?;
                    match from_servers(client, &again, limits).await {
                        (Some(b), _) => b,
                        (None, e) => return Err(format!("o celular reenviou, mas não baixou ({e})")),
                    }
                }
                _ => return Err(format!("não está mais no celular ({why})")),
            }
        }
    };
    Ok(json!({"file": write_media(id, bytes).await.ok_or("sem espaço para gravar")?, "mime": get("mime")}))
}

// Telefones de um cartão de contato (vCard).
fn vcard_text(name: Option<&str>, vcard: Option<&str>) -> String {
    let phones = vcard.unwrap_or("").lines().filter(|l| l.to_uppercase().contains("TEL")).filter_map(|l| l.rsplit(':').next()).map(|p| p.trim().to_owned());
    std::iter::once(name.unwrap_or("Contato").to_owned()).chain(phones).collect::<Vec<_>>().join("\n")
}
fn place_text(parts: [Option<&str>; 2], lat: Option<f64>, long: Option<f64>) -> String {
    let map = lat.zip(long).map(|(a, b)| format!("https://maps.google.com/?q={a},{b}"));
    parts.into_iter().flatten().map(str::to_owned).chain(map).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")
}

// Como kind_and_text, com tudo que aparece no WhatsApp: enquete, contato, local, evento, botões... Só para a tela de mensagens.
fn full_text(m: &wa::Message) -> Option<(&'static str, String)> {
    let b = m.get_base_message();
    let join = |v: Vec<Option<String>>| v.into_iter().flatten().filter(|s| !s.trim().is_empty()).collect::<Vec<_>>().join("\n");
    if let Some(x) = b.document_message.as_option() {
        return Some(("document", x.caption.clone().filter(|c| !c.is_empty()).or(x.file_name.clone()).unwrap_or_default()));
    }
    if let Some(x) = b.location_message.as_option() {
        return Some(("location", place_text([x.name.as_deref(), x.address.as_deref()], x.degrees_latitude, x.degrees_longitude)));
    }
    if let Some(x) = b.live_location_message.as_option() {
        return Some(("location", place_text([Some("Localização em tempo real"), x.caption.as_deref()], x.degrees_latitude, x.degrees_longitude)));
    }
    if let Some(x) = b.contact_message.as_option() {
        return Some(("vcard", vcard_text(x.display_name.as_deref(), x.vcard.as_deref())));
    }
    if let Some(x) = b.contacts_array_message.as_option() {
        return Some(("vcard", x.contacts.iter().map(|c| vcard_text(c.display_name.as_deref(), c.vcard.as_deref())).collect::<Vec<_>>().join("\n\n")));
    }
    if let Some(v) = kind_and_text(m) {
        return Some(v);
    }
    if let Some(x) = b.ptv_message.as_option() {
        return Some(("video", x.caption.clone().unwrap_or_default()));
    }
    let polls = [&b.poll_creation_message, &b.poll_creation_message_v2, &b.poll_creation_message_v3, &b.poll_creation_message_v5];
    if let Some(x) = polls.iter().find_map(|p| p.as_option()) {
        return Some(("poll", join(std::iter::once(x.name.clone()).chain(x.options.iter().map(|o| o.option_name.as_ref().map(|n| format!("• {n}")))).collect())));
    }
    if let Some(x) = b.event_message.as_option() {
        return Some(("event", join(vec![x.name.clone(), x.description.clone(), x.join_link.clone()])));
    }
    if let Some(x) = b.group_invite_message.as_option() {
        return Some(("chat", join(vec![Some(format!("Convite para o grupo {}", x.group_name.clone().unwrap_or_default())), x.caption.clone()])));
    }
    if let Some(x) = b.product_message.as_option() {
        let p = x.product.as_option();
        return Some(("product", join(vec![p.and_then(|p| p.title.clone()), p.and_then(|p| p.description.clone()), p.and_then(|p| p.url.clone()), x.body.clone()])));
    }
    if let Some(x) = b.order_message.as_option() {
        return Some(("order", join(vec![x.order_title.clone(), x.message.clone(), x.item_count.map(|n| format!("{n} itens"))])));
    }
    let text = if let Some(x) = b.buttons_message.as_option() {
        join(vec![x.content_text.clone(), x.footer_text.clone()])
    } else if let Some(x) = b.list_message.as_option() {
        join(vec![x.title.clone(), x.description.clone(), x.footer_text.clone()])
    } else if let Some(x) = b.interactive_message.as_option() {
        join(vec![x.body.as_option().and_then(|t| t.text.clone()), x.footer.as_option().and_then(|t| t.text.clone())])
    } else if let Some(x) = b.template_message.as_option() {
        join(x.hydrated_template.as_option().map(|t| vec![t.hydrated_content_text.clone(), t.hydrated_footer_text.clone()]).unwrap_or_default())
    } else if let Some(x) = b.template_button_reply_message.as_option() {
        x.selected_display_text.clone().unwrap_or_default()
    } else if let Some(x) = b.list_response_message.as_option() {
        join(vec![x.title.clone(), x.description.clone()])
    } else if let Some(x) = b.interactive_response_message.as_option() {
        x.body.as_option().and_then(|t| t.text.clone()).unwrap_or_default()
    } else {
        return None;
    };
    (!text.is_empty()).then_some(("chat", text))
}

// Conversa como o servidor guarda: pessoa = "<telefone>@s.whatsapp.net"; grupo = "...@g.us".
fn msg_json(chat: &str, group: bool, from_me: bool, sender: Option<String>, name: Option<String>, id: &str, ts: i64, m: &wa::Message) -> Option<Value> {
    let (kind, body) = full_text(m)?;
    // Mensagem que esta responde (citação).
    let quote = m.context_info().and_then(|c| {
        let (k, t) = c.quoted_message.as_option().and_then(full_text).unwrap_or(("chat", String::new()));
        Some(json!({"id": c.stanza_id.as_ref()?, "type": k, "body": t.chars().take(300).collect::<String>()}))
    });
    Some(json!({"chat": chat, "group": group, "from_me": from_me, "sender": sender, "name": name, "id": id, "ts": ts, "type": kind, "body": body.chars().take(4000).collect::<String>(), "quote": quote}))
}

async fn on_message(client: &Client, info: &MessageInfo, message: &wa::Message) {
    let src = &info.source;
    // Voto em enquete: vai cifrado para o servidor, que guarda a chave da enquete e pede para abrir (op "vote_decrypt").
    if let Some(u) = message.get_base_message().poll_update_message.as_option()
        && let (Some(key), Some(vote)) = (u.poll_creation_message_key.as_option(), u.vote.as_option())
    {
        let voter = if src.is_from_me { client.pn().map(|j| Jid::pn(user(&j))) } else { Some(src.sender.clone()) };
        let phone = match (&voter, src.sender_alt.as_ref().filter(|a| a.is_pn())) {
            (_, Some(a)) => Some(user(a)),
            (Some(v), None) => phone_of(client, v).await,
            _ => None,
        };
        out(json!({
            "ev": "voto", "chat": src.chat.to_string(), "poll": key.id, "voter": voter.map(|v| v.to_string()), "phone": phone,
            "name": (!info.push_name.is_empty()).then(|| info.push_name.to_string()),
            "payload": hex(vote.enc_payload.as_deref().unwrap_or_default()), "iv": hex(vote.enc_iv.as_deref().unwrap_or_default()),
        }));
        return;
    }
    if change_msg(client, info, message).await {
        return;
    }
    live_msg(client, info, message).await;
    let name = (!src.is_from_me && !info.push_name.is_empty()).then(|| info.push_name.to_string());
    let person = src.chat.is_pn() || src.chat.is_lid();
    // Quem é a outra pessoa: em conversa individual, o contato; em grupo, quem escreveu.
    let (jid, alt) = if src.is_from_me { (&src.chat, &src.recipient_alt) } else { (&src.sender, &src.sender_alt) };
    if src.is_from_me && !person {
        return;
    }
    let phone = match alt.as_ref().filter(|a| a.is_pn()) {
        Some(a) if !jid.is_pn() => Some(user(a)),
        _ => phone_of(client, jid).await,
    };
    let Some(phone) = phone else { return };
    if person || name.is_some() {
        out(json!({"ev": "book", "rows": [{"phone": phone, "name": name, "chat": person}]}));
    }
    // Mensagem numa conversa individual: "in" quando a pessoa escreve, "eu" quando o dono responde pelo celular.
    if person && let Some((kind, text)) = kind_and_text(message) {
        let body: String = text.chars().take(4000).collect();
        let ev = if src.is_from_me { "eu" } else { "in" };
        out(json!({"ev": ev, "phone": phone, "type": kind, "body": body, "id": info.id.to_string(), "name": name}));
    }
}

// Conversa de uma mensagem, como o servidor guarda, e se é grupo. Status, canais e listas ficam de fora.
async fn chat_of(client: &Client, src: &whatsapp_rust::types::message::MessageSource) -> Option<(String, bool)> {
    if src.chat.to_string().ends_with("@g.us") {
        return Some((src.chat.to_string(), true));
    }
    if !(src.chat.is_pn() || src.chat.is_lid()) {
        return None;
    }
    let other = if src.is_from_me { &src.chat } else { &src.sender };
    let alt = if src.is_from_me { &src.recipient_alt } else { &src.sender_alt };
    let phone = match alt.as_ref().filter(|a| a.is_pn()) {
        Some(a) if !other.is_pn() => user(a),
        _ => phone_of(client, other).await?,
    };
    Some((format!("{phone}@s.whatsapp.net"), false))
}

// Reação, texto editado ou mensagem apagada: muda uma mensagem que o servidor já tem. Devolve false se for mensagem comum.
async fn change_msg(client: &Client, info: &MessageInfo, message: &wa::Message) -> bool {
    use wa::message::protocol_message::Type;
    let b = message.get_base_message();
    let who = |src: &whatsapp_rust::types::message::MessageSource| if src.is_from_me { "eu".to_owned() } else { user(&src.sender) };
    let mut v = if let Some(r) = b.reaction_message.as_option() {
        json!({"ev": "reacao", "id": r.key.id, "emoji": r.text.clone().unwrap_or_default(), "de": who(&info.source)})
    } else if let Some(p) = b.protocol_message.as_option() {
        match p.r#type {
            Some(Type::REVOKE) => json!({"ev": "apagada", "id": p.key.id}),
            Some(Type::MESSAGE_EDIT) => match p.edited_message.as_option().and_then(kind_and_text) {
                Some((_, text)) => json!({"ev": "editada", "id": p.key.id, "body": text.chars().take(4000).collect::<String>()}),
                None => return true,
            },
            _ => return true,
        }
    } else {
        return false;
    };
    if let Some((chat, _)) = chat_of(client, &info.source).await {
        v["chat"] = json!(chat);
        out(v);
    }
    true
}

async fn live_msg(client: &Client, info: &MessageInfo, message: &wa::Message) {
    let src = &info.source;
    let Some((chat, group)) = chat_of(client, src).await else { return };
    let sender = if src.is_from_me { None } else if group { match src.sender_alt.as_ref().filter(|a| a.is_pn()) { Some(a) => Some(user(a)), None => phone_of(client, &src.sender).await } } else { Some(user(&parse(&chat).unwrap_or_else(|| src.sender.clone()))) };
    let name = (!src.is_from_me && !info.push_name.is_empty()).then(|| info.push_name.to_string());
    let id = info.id.to_string();
    let Some(mut v) = msg_json(&chat, group, src.is_from_me, sender, name, &id, info.timestamp.as_secs(), message) else { return };
    v["ref"] = json!(media_ref(message, &src.chat.to_string(), group.then(|| src.sender.to_string()).as_deref()));
    if let Some((file, mime)) = save_media(client, &id, message).await {
        v["file"] = json!(file);
        v["mime"] = json!(mime);
    }
    v["ev"] = json!("msg");
    out(v);
}

// Histórico que o celular manda ao conectar: quem tem conversa, nomes e telefones.
async fn on_history(client: &Client, lazy: &whatsapp_rust::types::events::LazyHistorySync) {
    let mut stream = lazy.stream();
    let mut chats = Vec::new();
    let (mut seen, mut found) = (0, 0);
    while let Ok(Some(c)) = stream.next_conversation() {
        let name = c.name.clone().or(c.display_name.clone());
        chats.push((c.id.clone(), c.pn_jid.clone(), name.clone()));
        // Últimas mensagens de cada conversa (sem baixar mídia antiga).
        if let Some(cj) = parse(&c.id) {
            let group = c.id.ends_with("@g.us");
            let chat: Option<String> = if group { Some(c.id.to_string()) } else { c.pn_jid.as_deref().and_then(parse).filter(|p| p.is_pn()).map(|p| format!("{}@s.whatsapp.net", user(&p))).or_else(|| cj.is_pn().then(|| format!("{}@s.whatsapp.net", user(&cj)))) };
            // O histórico pedido ao celular traz só o código interno (LID) da pessoa.
            let chat = match chat {
                None if !group => phone_of(client, &cj).await.map(|p| format!("{p}@s.whatsapp.net")),
                c => c,
            };
            seen += 1;
            found += if chat.is_some() { c.messages.len() } else { 0 };
            if let Some(chat) = chat {
                let mut rows = Vec::new();
                for h in c.messages.iter().rev().take(60) {
                    let Some(w) = h.message.as_option() else { continue };
                    let Some(m) = w.message.as_option() else { continue };
                    let key = &w.key;
                    let from_me = key.from_me.unwrap_or(false);
                    let sender = if from_me { None } else if group { w.participant.as_deref().or(key.participant.as_deref()).and_then(parse).map(|j| user(&j)) } else { Some(user(&parse(&chat).unwrap())) };
                    let id = key.id.clone().unwrap_or_default();
                    if let Some(mut v) = msg_json(&chat, group, from_me, sender, w.push_name.clone(), &id, w.message_timestamp.unwrap_or(0) as i64, m) {
                        let who = w.participant.as_deref().or(key.participant.as_deref());
                        v["ref"] = json!(media_ref(m, &c.id, who));
                        rows.push(v);
                    }
                }
                if !rows.is_empty() {
                    out(json!({"ev": "msgs", "name": name, "rows": rows}));
                }
            }
        }
    }
    out(json!({"ev": "historico", "conversas": seen, "mensagens": found}));
    let Ok(rest) = stream.remainder() else { return };
    let pairs: HashMap<String, String> = rest
        .phone_number_to_lid_mappings
        .iter()
        .filter_map(|m| Some((user(&parse(m.lid_jid.as_deref()?)?), user(&parse(m.pn_jid.as_deref()?)?))))
        .collect();
    let mut rows = Vec::new();
    let people = chats
        .into_iter()
        .map(|(id, pn, name)| (id, pn, name, true))
        .chain(rest.pushnames.iter().filter_map(|p| Some((p.id.clone()?, None, p.pushname.clone(), false))));
    for (id, pn, name, chat) in people.collect::<Vec<_>>() {
        let Some(jid) = parse(&id) else { continue };
        let phone = match pn.as_deref().and_then(parse) {
            Some(p) if p.is_pn() => Some(user(&p)),
            _ => match pairs.get(&user(&jid)) {
                Some(p) if jid.is_lid() => Some(p.clone()),
                _ => phone_of(client, &jid).await,
            },
        };
        if let Some(phone) = phone {
            rows.push(json!({"phone": phone, "name": name, "chat": chat}));
        }
    }
    if !rows.is_empty() {
        out(json!({"ev": "book", "rows": rows}));
    }
}

async fn on_event(event: &Event, client: &Client, acks: &Acks) {
    match event {
        Event::PairingQrCode(qr) => out(json!({"ev": "qr", "code": qr.code})),
        Event::PairingQrCodesExhausted(_) => out(json!({"ev": "qr_fim"})),
        Event::PairSuccess(_) => out(json!({"ev": "lido"})),
        Event::Connected(_) => {
            let me = client.pn().map(|j| user(&j));
            out(json!({"ev": "pronto", "me": me, "name": client.push_name(), "picture": null}));
            if let Some(jid) = client.pn() {
                let jid = Jid::pn(user(&jid));
                let request = ProfilePictureRequest::new(ProfilePictureTarget::Contact(&jid), ProfilePictureType::Preview);
                let picture = client.pictures().lookup(request).await.ok().and_then(|p| p.into_found());
                out(json!({"ev": "pronto", "me": me, "name": client.push_name(), "picture": picture.map(|p| p.url)}));
            }
        }
        Event::Disconnected(_) => out(json!({"ev": "caiu"})),
        Event::ConnectFailure(f) => out(json!({"ev": "falha", "msg": format!("{:?}", f.reason)})),
        Event::LoggedOut(_) => out(json!({"ev": "saiu"})),
        Event::StreamReplaced(_) => out(json!({"ev": "erro", "msg": "Esta conexão foi aberta em outro lugar"})),
        Event::ClientOutdated(_) => out(json!({"ev": "erro", "msg": "O WhatsApp pede uma versão mais nova do motor"})),
        Event::TemporaryBan(_) => out(json!({"ev": "ban"})),
        Event::ServerAck(a) if a.class.as_deref() == Some("message") => acks.add(&a.id, a.error.clone()),
        Event::Messages(batch) => {
            for m in batch.messages.iter() {
                on_message(client, &m.info, &m.message).await;
            }
        }
        // Entregue e lida, das mensagens que nós mandamos para uma pessoa.
        Event::Receipt(r) if !r.source.is_from_me && (r.source.chat.is_pn() || r.source.chat.is_lid()) => {
            use whatsapp_rust::types::presence::ReceiptType as T;
            let level = match r.r#type {
                T::Delivered => 1,
                T::Read | T::Played => 2,
                _ => return,
            };
            out(json!({"ev": "recibo", "ids": r.message_ids.iter().map(|i| i.to_string()).collect::<Vec<_>>(), "nivel": level}));
        }
        Event::HistorySync(lazy) => on_history(client, lazy).await,
        Event::ContactUpdate(c) => {
            let name = c.action.full_name.clone().or(c.action.first_name.clone());
            let phone = match c.action.pn_jid.as_deref().and_then(parse) {
                Some(p) => Some(user(&p)),
                None => phone_of(client, &c.jid).await,
            };
            if let (Some(phone), Some(name)) = (phone, name) {
                out(json!({"ev": "book", "rows": [{"phone": phone, "name": name, "saved": true}]}));
            }
        }
        _ => {}
    }
}

fn jpeg(img: &DynamicImage, quality: u8) -> Res<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    img.to_rgb8()
        .write_with_encoder(JpegEncoder::new_with_quality(&mut buf, quality))
        .map_err(text_err)?;
    Ok(buf.into_inner())
}
fn thumb(img: &DynamicImage) -> Option<Vec<u8>> {
    jpeg(&img.thumbnail(100, 100), 60).ok()
}

// Texto, com prévia de link quando o servidor manda título/descrição/imagem do site.
async fn text_message(client: &Client, text: &str, preview: &Value) -> wa::Message {
    if !preview.is_object() {
        return wa::Message::text(text);
    }
    let mut x = wa::message::ExtendedTextMessage::default();
    x.text = Some(text.to_owned());
    x.matched_text = preview["url"].as_str().map(str::to_owned);
    x.title = preview["title"].as_str().map(str::to_owned);
    x.description = preview["description"].as_str().map(str::to_owned);
    if let Some(p) = preview["image"].as_str()
        && let Ok(bytes) = tokio::fs::read(p).await
        && let Ok(img) = image::load_from_memory(&bytes)
    {
        x.jpeg_thumbnail = thumb(&img);
    }
    let _ = client;
    let mut m = wa::Message::default();
    m.extended_text_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
    m
}

// Menções (aparecem em azul e avisam a pessoa), resposta citando outra mensagem e visualização única.
fn mark(m: &mut wa::Message, req: &Value, me: Option<String>, to: &str) {
    let mentions: Vec<String> = req["mentions"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_owned)).collect()).unwrap_or_default();
    if !mentions.is_empty() {
        if let Some(text) = m.conversation.take() {
            let mut x = wa::message::ExtendedTextMessage::default();
            x.text = Some(text);
            m.extended_text_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
        }
        let ci = || {
            let mut c = wa::ContextInfo::default();
            c.mentioned_jid = mentions.clone();
            whatsapp_rust::waproto::protobuf::MessageField::some(c)
        };
        if let Some(x) = m.extended_text_message.as_option_mut() {
            x.context_info = ci();
        } else if let Some(x) = m.image_message.as_option_mut() {
            x.context_info = ci();
        } else if let Some(x) = m.video_message.as_option_mut() {
            x.context_info = ci();
        }
    }
    let q = &req["quote"];
    if let Some(id) = q["id"].as_str() {
        if let Some(text) = m.conversation.take() {
            let mut x = wa::message::ExtendedTextMessage::default();
            x.text = Some(text);
            m.extended_text_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
        }
        let mut c = wa::ContextInfo::default();
        c.stanza_id = Some(id.to_owned());
        c.participant = if q["from_me"].as_bool() == Some(true) { me } else { Some(q["sender"].as_str().map(|s| format!("{s}@s.whatsapp.net")).unwrap_or_else(|| to.to_owned())) };
        c.quoted_message = whatsapp_rust::waproto::protobuf::MessageField::some(wa::Message::text(q["body"].as_str().unwrap_or("")));
        m.set_context_info(c);
    }
    if req["view_once"].as_bool() == Some(true) {
        if let Some(x) = m.image_message.as_option_mut() {
            x.view_once = Some(true);
        } else if let Some(x) = m.video_message.as_option_mut() {
            x.view_once = Some(true);
        }
    }
}

// Monta a mensagem de um arquivo. O que o celular não abre direto (vídeo que não é MP4, áudio WAV...) vai como documento.
async fn file_message(client: &Client, step: &Value) -> Res<wa::Message> {
    let get = |k: &str| step[k].as_str().unwrap_or("").to_owned();
    let (kind, mime, name) = (get("kind"), get("mime"), get("name"));
    let bytes = tokio::fs::read(get("path")).await.map_err(text_err)?;
    let up = |bytes: Vec<u8>, t: MediaType| async move { client.upload(bytes, t, UploadOptions::default()).await.map_err(text_err) };
    if kind == "image" {
        let is_jpeg = mime == "image/jpeg";
        let (body, small, w, h) = tokio::task::spawn_blocking(move || -> Res<_> {
            let img = image::load_from_memory(&bytes).map_err(text_err)?;
            let body = if is_jpeg { bytes } else { jpeg(&img, 88)? };
            Ok((body, thumb(&img), img.width(), img.height()))
        })
        .await
        .map_err(text_err)??;
        let mut options = ImageOptions::default().with_mimetype("image/jpeg");
        options.jpeg_thumbnail = small;
        let mut m = image_message(up(body, MediaType::Image).await?, options);
        if let Some(i) = m.image_message.as_option_mut() {
            i.width = Some(w);
            i.height = Some(h);
        }
        return Ok(m);
    }
    if kind == "video" && mime == "video/mp4" {
        let poster = match step["thumb"].as_str() {
            Some(p) => tokio::fs::read(p).await.ok().and_then(|b| image::load_from_memory(&b).ok()),
            None => None,
        };
        let mut options = VideoOptions::default().with_mimetype(mime);
        options.jpeg_thumbnail = poster.as_ref().and_then(thumb);
        options.duration_seconds = step["seconds"].as_u64().map(|s| s as u32);
        let mut m = video_message(up(bytes, MediaType::Video).await?, options);
        if let (Some(v), Some(p)) = (m.video_message.as_option_mut(), poster) {
            v.width = Some(p.width());
            v.height = Some(p.height());
        }
        return Ok(m);
    }
    let audio = match mime.split(';').next().unwrap_or("") {
        "audio/mpeg" | "audio/mp3" => Some("audio/mpeg"),
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => Some("audio/mp4"),
        "audio/aac" => Some("audio/aac"),
        "audio/amr" => Some("audio/amr"),
        "audio/ogg" => Some("audio/ogg; codecs=opus"),
        _ => None,
    };
    if kind == "sticker" {
        // Figurinha: a imagem vira WEBP 512x512 com fundo transparente.
        let webp = tokio::task::spawn_blocking(move || -> Res<Vec<u8>> {
            let img = image::load_from_memory(&bytes).map_err(text_err)?.resize(512, 512, image::imageops::FilterType::Lanczos3).to_rgba8();
            let mut canvas = image::RgbaImage::new(512, 512);
            image::imageops::overlay(&mut canvas, &img, ((512 - img.width()) / 2) as i64, ((512 - img.height()) / 2) as i64);
            let mut buf = Cursor::new(Vec::new());
            image::codecs::webp::WebPEncoder::new_lossless(&mut buf)
                .encode(canvas.as_raw(), 512, 512, image::ExtendedColorType::Rgba8)
                .map_err(text_err)?;
            Ok(buf.into_inner())
        })
        .await
        .map_err(text_err)??;
        let up = up(webp, MediaType::Sticker).await?;
        let mut m = wa::Message::default();
        let mut x = wa::message::StickerMessage::default();
        x.url = Some(up.url);
        x.direct_path = Some(up.direct_path);
        x.media_key = Some(up.media_key.to_vec());
        x.file_sha256 = Some(up.file_sha256.to_vec());
        x.file_enc_sha256 = Some(up.file_enc_sha256.to_vec());
        x.file_length = Some(up.file_length);
        x.media_key_timestamp = Some(up.media_key_timestamp);
        x.mimetype = Some("image/webp".into());
        x.width = Some(512);
        x.height = Some(512);
        m.sticker_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
        return Ok(m);
    }
    if let (true, Some(audio)) = (kind == "audio", audio) {
        // Mensagem de voz (bolinha do microfone) só em OGG/Opus; o servidor converte antes.
        let ptt = step["ptt"].as_bool() == Some(true) && audio.starts_with("audio/ogg");
        let mut options = AudioOptions::default().with_mimetype(audio).with_ptt(ptt);
        options.duration_seconds = step["seconds"].as_u64().map(|s| s as u32);
        return Ok(audio_message(up(bytes, MediaType::Audio).await?, options));
    }
    let options = DocumentOptions::default().with_mimetype(mime).with_file_name(name.clone()).with_title(name);
    Ok(document_message(up(bytes, MediaType::Document).await?, options))
}

async fn run(client: &Arc<Client>, acks: &Acks, req: &Value) -> Res<Value> {
    let get = |k: &str| req[k].as_str().unwrap_or("").to_owned();
    match req["op"].as_str().unwrap_or("") {
        "check" => {
            let found = client.contacts().is_on_whatsapp(&[Jid::pn(get("phone"))]).await.map_err(text_err)?;
            let Some(r) = found.into_iter().next().filter(|r| r.is_registered) else {
                return Ok(json!({"exists": false}));
            };
            let pn = if r.jid.is_pn() { Some(user(&r.jid)) } else { r.pn_jid.as_ref().map(user) };
            let business = r.verified_name.as_ref().and_then(|v| v.name.clone());
            Ok(json!({"exists": true, "phone": pn, "name": business}))
        }
        "send" => {
            let to = get("to");
            let jid = if to.contains('@') { parse(&to).ok_or("destino inválido")? } else { Jid::pn(to) };
            // "Digitando..." (ou "gravando áudio...") alguns segundos antes, como uma pessoa.
            if let Some(ms) = req["typing"].as_u64().filter(|&ms| ms > 0) {
                let cs = client.chatstate();
                let _ = if req["ptt"].as_bool() == Some(true) { cs.send_recording(&jid).await } else { cs.send_composing(&jid).await };
                tokio::time::sleep(Duration::from_millis(ms.min(15000))).await;
                let _ = cs.send_paused(&jid).await;
            }
            // Enquete nativa: comum (selectable = quantas pode marcar) ou quiz (correct = índice da certa).
            if req["poll"].is_object() {
                let p = &req["poll"];
                let name = p["name"].as_str().unwrap_or("");
                let options: Vec<String> = p["options"]
                    .as_array()
                    .map(|a| a.iter().filter_map(|o| o.as_str().map(str::to_owned)).collect())
                    .unwrap_or_default();
                // Canal: enquete aberta (sem cifra e sem quiz).
                if req["to"].as_str().unwrap_or("").ends_with("@newsletter") {
                    let sent = client.newsletter().send_poll(&jid, name, &options, p["selectable"].as_u64().unwrap_or(1).min(1) as u32).await.map_err(text_err)?;
                    return Ok(json!({"id": sent.message_id.to_string()}));
                }
                let polls = client.polls();
                let created = match p["correct"].as_u64() {
                    Some(i) => polls.create_quiz(jid, name, &options, i as usize).await,
                    None => polls.create(jid, name, &options, p["selectable"].as_u64().unwrap_or(1) as u32).await,
                }
                .map_err(text_err)?;
                let id = created.send_result().message_id.to_string();
                acks.wait(&id).await?;
                return Ok(json!({"id": id, "secret": hex(created.secret().as_bytes()), "creator": created.creator().to_string()}));
            }
            let mut message = if req["location"].is_object() {
                let l = &req["location"];
                let mut m = wa::Message::default();
                let mut x = wa::message::LocationMessage::default();
                x.degrees_latitude = l["lat"].as_f64();
                x.degrees_longitude = l["lng"].as_f64();
                x.name = l["name"].as_str().map(str::to_owned);
                x.address = l["address"].as_str().map(str::to_owned);
                m.location_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
                m
            } else if req["contact"].is_object() {
                let c = &req["contact"];
                let (name, phone) = (c["name"].as_str().unwrap_or(""), c["phone"].as_str().unwrap_or(""));
                let mut m = wa::Message::default();
                let mut x = wa::message::ContactMessage::default();
                x.display_name = Some(name.to_owned());
                x.vcard = Some(format!("BEGIN:VCARD\nVERSION:3.0\nFN:{name}\nTEL;type=CELL;type=VOICE;waid={phone}:+{phone}\nEND:VCARD"));
                m.contact_message = whatsapp_rust::waproto::protobuf::MessageField::some(x);
                m
            } else if let Some(t) = req["text"].as_str() {
                text_message(client, t, &req["preview"]).await
            } else {
                file_message(client, req).await?
            };
            mark(&mut message, req, client.pn().map(|j| Jid::pn(user(&j)).to_string()), &jid.to_string());
            let sent = client.send_message(jid, message).await.map_err(text_err)?;
            let id = sent.message_id.to_string();
            acks.wait(&id).await?;
            Ok(json!({"id": id}))
        }
        // Baixa agora a mídia que não estava guardada.
        "media" => fetch_media(client, &get("id"), req["from_me"].as_bool() == Some(true), &req["ref"]).await,
        // Pede ao celular as mensagens anteriores a uma; elas chegam depois, pelo evento "msgs".
        "history" => {
            let chat = parse(&get("chat")).ok_or("conversa inválida")?;
            let (id, mine, ms) = (get("before"), req["from_me"].as_bool() == Some(true), req["ts"].as_i64().unwrap_or(0) * 1000);
            // O celular pode conhecer a pessoa pelo telefone ou pelo código interno (LID): pede pelos dois.
            if chat.is_pn()
                && let Ok(Some(e)) = client.get_lid_pn_entry(&chat).await
            {
                let lid = Jid::lid(e.lid.to_string());
                let _ = client.fetch_message_history(&lid, &id, mine, ms, 50).await;
            }
            client.fetch_message_history(&chat, &id, mine, ms, 50).await.map_err(text_err)?;
            Ok(json!({}))
        }
        // Marca como lidas (o ✓✓ azul do outro lado).
        "seen" => {
            let chat = parse(&get("chat")).ok_or("conversa inválida")?;
            let ids: Vec<&str> = req["ids"].as_array().map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
            client.mark_as_read(&chat, None, &ids).await.map_err(text_err)?;
            Ok(json!({}))
        }
        "groups" => {
            let list = client.groups().list_participating().await.map_err(text_err)?;
            Ok(list.iter().map(|g| json!({"id": g.id.to_string(), "name": g.subject, "size": g.participant_count})).collect())
        }
        "members" => {
            let jid = parse(&get("group")).ok_or("grupo inválido")?;
            let meta = client.groups().fetch_metadata(&jid).await.map_err(text_err)?;
            let mut phones = Vec::new();
            for p in &meta.participants {
                phones.push(match &p.phone_number {
                    Some(pn) => Some(user(pn)),
                    None => phone_of(client, &p.jid).await,
                });
            }
            Ok(json!({"name": meta.subject, "phones": phones}))
        }
        // Abre um voto com a chave da enquete (guardada pelo servidor) e devolve os sha256 das alternativas escolhidas.
        "vote_decrypt" => {
            let (payload, iv, secret) = (unhex(&get("payload"))?, unhex(&get("iv"))?, unhex(&get("secret"))?);
            let (creator, voter) = (parse(&get("creator")).ok_or("criador inválido")?, parse(&get("voter")).ok_or("votante inválido")?);
            let ct = whatsapp_rust::PollVoteCiphertext { enc_payload: &payload, enc_iv: &iv };
            let hashes = client.polls().decrypt_vote_raw(ct, &secret, &get("poll"), &creator, &voter).await.map_err(text_err)?;
            Ok(json!(hashes.iter().map(|h| hex(h)).collect::<Vec<_>>()))
        }
        "logout" => {
            let _ = client.logout().await;
            Ok(json!({}))
        }
        op => match extra::run(client, acks, op, req).await {
            Some(r) => r,
            None => Err(format!("pedido desconhecido: {op}")),
        },
    }
}

#[tokio::main(worker_threads = 2)]
async fn main() {
    let _ = log::set_logger(&Log);
    log::set_max_level(std::env::var("MOTOR_LOG").ok().and_then(|l| l.parse().ok()).unwrap_or(log::LevelFilter::Off));
    let db = std::env::args().nth(1).expect("uso: zapfuse-motor <sessao.db>");
    // Mídias recebidas ficam ao lado da sessão (pasta "midia").
    let _ = MEDIA_DIR.set(std::path::Path::new(&db).parent().map(|p| p.join("midia")).unwrap_or_else(|| "midia".into()));
    if let Err(e) = start(&db).await {
        out(json!({"ev": "erro", "msg": e}));
        std::process::exit(1);
    }
    // Pedidos e eventos em andamento não seguram o fechamento.
    std::process::exit(0);
}

// Versão atual do WhatsApp Web, lida de connect.facebook.net (mesmo número, é a fonte que a biblioteca usa no navegador).
// A fonte padrão (web.whatsapp.com/sw.js) responde 429 para o servidor e, sem ela, o QR Code nunca vem.
async fn web_version() -> Option<(u32, u32, u32)> {
    use whatsapp_rust::http::{HttpClient, HttpRequest, UreqHttpClient};
    let req = HttpRequest::get("https://connect.facebook.net/en_US/sdk.js");
    let res = tokio::time::timeout(Duration::from_secs(15), UreqHttpClient::new().execute(req)).await.ok()?.ok()?;
    whatsapp_rust::version::parse_meta_sdk_js(std::str::from_utf8(&res.body).ok()?)
}

async fn start(db: &str) -> Res<()> {
    let acks = Arc::new(Acks { seen: Mutex::default(), bump: watch::channel(0).0 });
    let on_acks = acks.clone();
    let store = SqliteStore::open(db).await.map_err(text_err)?;
    // shortcut: a versão vale enquanto o motor estiver aberto; ele reabre a cada publicação. Se um dia o WhatsApp recusar por versão antiga, buscar de novo.
    let mut bot = Bot::builder()
        .with_backend(store)
        .with_transport_factory(TokioWebSocketTransportFactory::new().with_dialer(Dialer))
        .with_device_props(
            DevicePropsOverride::new()
                .with_os("ZapFuse".to_owned())
                .with_platform_type(wa::device_props::PlatformType::DESKTOP),
        )
        .on_event(move |event, client| {
            let acks = on_acks.clone();
            async move { on_event(&event, &client, &acks).await }
        });
    if let Some(v) = web_version().await {
        bot = bot.with_version(v);
    }
    let bot = bot.build().await.map_err(text_err)?;
    let mut handle = bot.spawn();
    let client = handle.client();
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    loop {
        tokio::select! {
            _ = &mut handle => return Ok(()),
            line = lines.next_line() => {
                let Ok(Some(line)) = line else { break };
                let Ok(req) = serde_json::from_str::<Value>(&line) else { continue };
                let (client, acks) = (client.clone(), acks.clone());
                tokio::spawn(async move {
                    let id = req["pedido"].clone();
                    // Uma falha interna no pedido também precisa de resposta; sem isto o painel espera até o tempo acabar.
                    out(match tokio::spawn(async move { run(&client, &acks, &req).await }).await {
                        Ok(Ok(ok)) => json!({"id": id, "ok": ok}),
                        Ok(Err(err)) => json!({"id": id, "err": err}),
                        Err(e) => json!({"id": id, "err": format!("falha interna: {e}")}),
                    });
                });
            }
        }
    }
    let _ = tokio::time::timeout(Duration::from_secs(8), handle.shutdown()).await;
    Ok(())
}
