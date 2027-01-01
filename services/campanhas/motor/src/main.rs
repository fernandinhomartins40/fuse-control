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

// Baixa a mídia de uma mensagem recebida (até 16 MB) para a pasta da sessão. Devolve (arquivo, tipo).
async fn save_media(client: &Client, id: &str, m: &wa::Message) -> Option<(String, String)> {
    use whatsapp_rust::download::DownloadLimits;
    let dir = MEDIA_DIR.get()?;
    let b = m.get_base_message();
    let (d, mime, len): (&dyn whatsapp_rust::download::Downloadable, Option<String>, Option<u64>) = if let Some(x) = b.image_message.as_option() {
        (x, x.mimetype.clone(), x.file_length)
    } else if let Some(x) = b.video_message.as_option() {
        (x, x.mimetype.clone(), x.file_length)
    } else if let Some(x) = b.audio_message.as_option() {
        (x, x.mimetype.clone(), x.file_length)
    } else if let Some(x) = b.document_message.as_option() {
        (x, x.mimetype.clone(), x.file_length)
    } else if let Some(x) = b.sticker_message.as_option() {
        (x, x.mimetype.clone(), x.file_length)
    } else {
        return None;
    };
    if len.unwrap_or(0) > MEDIA_MAX {
        return None;
    }
    let mime = mime.unwrap_or_else(|| "application/octet-stream".into());
    let bytes = client.download(d, DownloadLimits::new(MEDIA_MAX + 1024 * 1024, MEDIA_MAX)).await.ok()?;
    let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric()).take(64).collect();
    let path = dir.join(&safe);
    let _ = tokio::fs::create_dir_all(dir).await;
    tokio::fs::write(&path, bytes).await.ok()?;
    Some((path.to_string_lossy().into_owned(), mime))
}

// Conversa como o servidor guarda: pessoa = "<telefone>@s.whatsapp.net"; grupo = "...@g.us".
fn msg_json(chat: &str, group: bool, from_me: bool, sender: Option<String>, name: Option<String>, id: &str, ts: i64, m: &wa::Message) -> Option<Value> {
    let (kind, body) = kind_and_text(m)?;
    // Mensagem que esta responde (citação).
    let quote = m.context_info().and_then(|c| {
        let (k, t) = c.quoted_message.as_option().and_then(kind_and_text).unwrap_or(("chat", String::new()));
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
    if !src.is_from_me && let Some((file, mime)) = save_media(client, &id, message).await {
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
    while let Ok(Some(c)) = stream.next_conversation() {
        let name = c.name.clone().or(c.display_name.clone());
        chats.push((c.id.clone(), c.pn_jid.clone(), name.clone()));
        // Últimas mensagens de cada conversa (sem baixar mídia antiga).
        if let Some(cj) = parse(&c.id) {
            let group = c.id.ends_with("@g.us");
            let chat: Option<String> = if group { Some(c.id.to_string()) } else { c.pn_jid.as_deref().and_then(parse).filter(|p| p.is_pn()).map(|p| format!("{}@s.whatsapp.net", user(&p))).or_else(|| cj.is_pn().then(|| format!("{}@s.whatsapp.net", user(&cj)))) };
            if let Some(chat) = chat {
                let mut rows = Vec::new();
                for h in c.messages.iter().rev().take(40) {
                    let Some(w) = h.message.as_option() else { continue };
                    let Some(m) = w.message.as_option() else { continue };
                    let key = &w.key;
                    let from_me = key.from_me.unwrap_or(false);
                    let sender = if from_me { None } else if group { w.participant.as_deref().or(key.participant.as_deref()).and_then(parse).map(|j| user(&j)) } else { Some(user(&parse(&chat).unwrap())) };
                    let id = key.id.clone().unwrap_or_default();
                    if let Some(v) = msg_json(&chat, group, from_me, sender, w.push_name.clone(), &id, w.message_timestamp.unwrap_or(0) as i64, m) {
                        rows.push(v);
                    }
                }
                if !rows.is_empty() {
                    out(json!({"ev": "msgs", "name": name, "rows": rows}));
                }
            }
        }
    }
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
                    out(match run(&client, &acks, &req).await {
                        Ok(ok) => json!({"id": req["id"], "ok": ok}),
                        Err(err) => json!({"id": req["id"], "err": err}),
                    });
                });
            }
        }
    }
    let _ = tokio::time::timeout(Duration::from_secs(8), handle.shutdown()).await;
    Ok(())
}
