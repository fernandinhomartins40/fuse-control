// Funções nativas do WhatsApp além de "mandar mensagem": editar, apagar, reagir, fixar, eventos,
// Status, Canais e administração de grupos. Cada pedido chega como JSON (op + campos) e responde JSON.
use serde_json::{Value, json};
use whatsapp_rust::prelude::*;
use whatsapp_rust::{
    EventCreationParams, GroupCreateOptions, GroupDescription, GroupParticipantOptions, GroupSubject, PinDuration,
    PreviousDescription, StatusSendOptions,
};

use crate::{Acks, Res, parse, text_err, user};

fn chrono_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

// Pessoa ou grupo: "...@g.us", "...@s.whatsapp.net" ou só o telefone.
pub fn jid_of(s: &str) -> Res<Jid> {
    if s.contains('@') { parse(s).ok_or_else(|| format!("endereço inválido: {s}")) } else if s.chars().all(|c| c.is_ascii_digit()) && !s.is_empty() { Ok(Jid::pn(s)) } else { Err(format!("endereço inválido: {s}")) }
}
fn jids(v: &Value) -> Res<Vec<Jid>> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str()).map(jid_of).collect()).unwrap_or(Ok(Vec::new()))
}
fn s<'a>(req: &'a Value, k: &str) -> &'a str {
    req[k].as_str().unwrap_or("")
}

// Mensagem enviada por este número (para editar, apagar, reagir e fixar).
fn own_ref<'a>(chat: &'a Jid, id: &str) -> Res<MessageRef<'a>> {
    MessageRef::new(chat, MessageId::new(id).map_err(text_err)?, None, true).map_err(text_err)
}

// Respostas por participante: quem entrou, quem não (e o motivo que o WhatsApp deu).
fn changes(list: Vec<impl std::fmt::Debug>) -> Value {
    json!(list.iter().map(|r| format!("{r:?}")).collect::<Vec<_>>())
}

pub async fn run(client: &Client, acks: &Acks, op: &str, req: &Value) -> Option<Res<Value>> {
    let chat = || jid_of(s(req, "chat"));
    Some(
        async {
            match op {
                // ---- Depois de enviar ----
                "edit" => {
                    let c = chat()?;
                    let target = own_ref(&c, s(req, "id"))?;
                    let sent = client.edit_message(EditRequest::new(target, wa::Message::text(s(req, "text")))).await.map_err(text_err)?;
                    acks.wait(&sent.message_id.to_string()).await?;
                    Ok(json!({}))
                }
                "revoke" => {
                    let c = chat()?;
                    let sent = client.revoke_message(&own_ref(&c, s(req, "id"))?).await.map_err(text_err)?;
                    acks.wait(&sent.message_id.to_string()).await?;
                    Ok(json!({}))
                }
                "react" => {
                    let c = chat()?;
                    // Mensagem da outra pessoa: em grupo, precisa dizer quem escreveu.
                    let from_me = req["from_me"].as_bool().unwrap_or(true);
                    let who = req["sender"].as_str().filter(|_| !from_me).map(|p| Jid::pn(p.to_owned()));
                    let target = MessageRef::new(&c, MessageId::new(s(req, "id")).map_err(text_err)?, who.as_ref(), from_me).map_err(text_err)?;
                    let sent = client.send_reaction(&target, s(req, "emoji")).await.map_err(text_err)?;
                    acks.wait(&sent.message_id.to_string()).await?;
                    Ok(json!({}))
                }
                "pin" => {
                    let c = chat()?;
                    let target = own_ref(&c, s(req, "id"))?;
                    let sent = match req["days"].as_u64() {
                        Some(0) => client.unpin_message(&target).await,
                        Some(d) if d >= 30 => client.pin_message(&target, PinDuration::Days30).await,
                        Some(d) if d >= 7 => client.pin_message(&target, PinDuration::Days7).await,
                        _ => client.pin_message(&target, PinDuration::Hours24).await,
                    }
                    .map_err(text_err)?;
                    acks.wait(&sent.message_id.to_string()).await?;
                    Ok(json!({}))
                }
                // ---- Evento com "Vou / Não vou" ----
                "event" => {
                    let mut p = EventCreationParams::builder().name(s(req, "name").to_owned()).build();
                    p.description = req["description"].as_str().filter(|d| !d.is_empty()).map(str::to_owned);
                    p.start_time = req["start"].as_i64();
                    p.end_time = req["end"].as_i64();
                    p.join_link = req["link"].as_str().filter(|d| !d.is_empty()).map(str::to_owned);
                    if let Some(place) = req["place"].as_str().filter(|d| !d.is_empty()) {
                        let mut loc = wa::message::LocationMessage::default();
                        loc.name = Some(place.to_owned());
                        p.location = Some(loc);
                    }
                    let created = client.events().create(chat()?, p).await.map_err(text_err)?;
                    let id = created.send_result().message_id.to_string();
                    acks.wait(&id).await?;
                    Ok(json!({"id": id}))
                }
                // ---- Status do WhatsApp (quem vê: os contatos informados) ----
                "status" => {
                    let to = jids(&req["recipients"])?;
                    if to.is_empty() {
                        return Err("nenhum contato para ver o Status".into());
                    }
                    let message = if req["text"].is_string() && !req["path"].is_string() {
                        let mut m = wa::Message::default();
                        let mut t = wa::message::ExtendedTextMessage::default();
                        t.text = Some(s(req, "text").to_owned());
                        t.background_argb = Some(req["argb"].as_u64().unwrap_or(0xFF1F2C34) as u32);
                        m.extended_text_message = whatsapp_rust::waproto::protobuf::MessageField::some(t);
                        m
                    } else {
                        let mut m = crate::file_message(client, req).await?;
                        if let Some(caption) = req["text"].as_str().filter(|t| !t.is_empty()) {
                            if let Some(i) = m.image_message.as_option_mut() {
                                i.caption = Some(caption.to_owned());
                            } else if let Some(v) = m.video_message.as_option_mut() {
                                v.caption = Some(caption.to_owned());
                            }
                        }
                        m
                    };
                    let sent = client.status().send_raw(message, &to, StatusSendOptions::default()).await.map_err(text_err)?;
                    Ok(json!({"id": sent.message_id.to_string()}))
                }
                // ---- Canais do WhatsApp ----
                "channels" => {
                    let list = client.newsletter().list_subscribed().await.map_err(text_err)?;
                    Ok(json!(list.iter().map(|n| json!({"id": n.jid.to_string(), "name": n.name, "followers": n.subscriber_count, "role": n.role.as_ref().map(|r| format!("{r:?}"))})).collect::<Vec<_>>()))
                }
                // ---- Grupos ----
                "group_create" => {
                    let mut o = GroupCreateOptions::new(s(req, "name"));
                    o.participants = jids(&req["members"])?.into_iter().map(GroupParticipantOptions::new).collect();
                    if let Some(d) = req["description"].as_str().filter(|d| !d.is_empty()) {
                        o.description = Some(GroupDescription::new(d).map_err(text_err)?);
                    }
                    let r = client.groups().create_group(o).await.map_err(text_err)?;
                    Ok(json!({"id": r.metadata.id.to_string(), "name": r.metadata.subject}))
                }
                "group_subject" => {
                    client.groups().set_subject(chat()?, GroupSubject::new(s(req, "name")).map_err(text_err)?).await.map_err(text_err)?;
                    Ok(json!({}))
                }
                "group_description" => {
                    let d = req["description"].as_str().filter(|d| !d.is_empty()).map(GroupDescription::new).transpose().map_err(text_err)?;
                    client.groups().set_description(chat()?, d, PreviousDescription::Resolve).await.map_err(text_err)?;
                    Ok(json!({}))
                }
                "group_picture" => {
                    let bytes = tokio::fs::read(s(req, "path")).await.map_err(text_err)?;
                    let img = image::load_from_memory(&bytes).map_err(text_err)?;
                    let side = img.width().min(img.height());
                    let square = img.crop_imm((img.width() - side) / 2, (img.height() - side) / 2, side, side).resize(640, 640, image::imageops::FilterType::Lanczos3);
                    client.groups().set_profile_picture(chat()?, crate::jpeg(&square, 85)?).await.map_err(text_err)?;
                    Ok(json!({}))
                }
                // fechado = só admins enviam mensagens; travado = só admins mudam nome, foto e descrição.
                "group_settings" => {
                    let c = chat()?;
                    if let Some(v) = req["closed"].as_bool() {
                        client.groups().set_announce(c.clone(), v).await.map_err(text_err)?;
                    }
                    if let Some(v) = req["locked"].as_bool() {
                        client.groups().set_locked(c.clone(), v).await.map_err(text_err)?;
                    }
                    if let Some(v) = req["ephemeral"].as_u64() {
                        client.groups().set_ephemeral(c.clone(), v as u32).await.map_err(text_err)?;
                    }
                    Ok(json!({}))
                }
                "group_invite" => {
                    let link = client.groups().get_invite_link(chat()?, req["reset"].as_bool().unwrap_or(false)).await.map_err(text_err)?;
                    Ok(json!({"link": link}))
                }
                // Entra pelo código do convite; pending = o grupo pede aprovação de um administrador.
                "group_join" => {
                    let r = client.groups().join_with_invite_code(s(req, "code")).await.map_err(text_err)?;
                    Ok(json!({"id": r.group_jid().to_string(), "pending": matches!(r, whatsapp_rust::JoinGroupResult::PendingApproval(_))}))
                }
                "group_requests" => {
                    let list = client.groups().get_membership_requests(chat()?).await.map_err(text_err)?;
                    let mut out = Vec::new();
                    for r in &list {
                        out.push(json!({"jid": r.jid.to_string(), "phone": crate::phone_of(client, &r.jid).await}));
                    }
                    Ok(json!(out))
                }
                "group_members" => {
                    let c = chat()?;
                    let who = jids(&req["members"])?;
                    let g = client.groups();
                    let r = match s(req, "action") {
                        "add" => g.add_participants(c, &who).await,
                        "remove" => g.remove_participants(c, &who).await,
                        "promote" => g.promote_participants(c, &who).await,
                        "demote" => g.demote_participants(c, &who).await,
                        "approve" => g.approve_membership_requests(c, &who).await,
                        "reject" => g.reject_membership_requests(c, &who).await,
                        a => return Err(format!("ação de grupo desconhecida: {a}")),
                    }
                    .map_err(text_err)?;
                    Ok(json!({"result": changes(r)}))
                }
                // ---- Conversas e contatos ----
                "contact_save" => {
                    let j = jid_of(s(req, "phone"))?;
                    let name = req["name"].as_str().filter(|n| !n.is_empty()).map(str::to_owned);
                    let first = name.as_deref().and_then(|n| n.split_whitespace().next()).map(str::to_owned);
                    client.chat_actions().save_contact(&j, name, first, true).await.map_err(text_err)?;
                    Ok(json!({}))
                }
                "contact_remove" => {
                    client.chat_actions().remove_contact(&jid_of(s(req, "phone"))?).await.map_err(text_err)?;
                    Ok(json!({}))
                }
                "block" => {
                    let j = jid_of(s(req, "phone"))?;
                    if req["on"].as_bool() == Some(false) { client.blocking().unblock(&j).await } else { client.blocking().block(&j).await }.map_err(text_err)?;
                    Ok(json!({}))
                }
                // Ações na conversa: arquivar, fixar, silenciar (horas; 0 = sempre) e marcar como lida/não lida.
                "chat" => {
                    let c = chat()?;
                    let ca = client.chat_actions();
                    let on = req["on"].as_bool() != Some(false);
                    match s(req, "action") {
                        "archive" => if on { ca.archive_chat(&c, None).await } else { ca.unarchive_chat(&c, None).await },
                        "pin" => if on { ca.pin_chat(&c).await } else { ca.unpin_chat(&c).await },
                        "mute" if !on => ca.unmute_chat(&c).await,
                        "mute" => match req["hours"].as_i64().filter(|h| *h > 0) {
                            Some(h) => ca.mute_chat_until(&c, chrono_ms() + h * 3_600_000).await,
                            None => ca.mute_chat(&c).await,
                        },
                        "read" => ca.mark_chat_as_read(&c, on, None).await,
                        a => return Err(format!("ação desconhecida: {a}")),
                    }
                    .map_err(text_err)?;
                    Ok(json!({}))
                }
                // Etiquetas do WhatsApp Business (só em conta Business).
                "labels" => {
                    let v = client.labels().view_all().await.map_err(text_err)?;
                    let count = |id: &str| v.memberships.iter().filter(|m| m.label_id == id).count();
                    Ok(json!(v.labels.iter().filter(|l| l.is_active != Some(false)).map(|l| json!({"id": l.id, "name": l.name, "chats": count(&l.id)})).collect::<Vec<_>>()))
                }
                "label_create" => {
                    let id = format!("{}", chrono_ms() % 1_000_000_000);
                    client.labels().create_label(&id, s(req, "name"), req["color"].as_i64().unwrap_or(1) as i32).await.map_err(text_err)?;
                    Ok(json!({"id": id}))
                }
                "label_chat" => {
                    let c = chat()?;
                    let id = s(req, "label");
                    if req["on"].as_bool() == Some(false) { client.labels().remove_chat_label(id, &c).await.map(|_| ()) } else { client.labels().add_chat_label(id, &c).await.map(|_| ()) }.map_err(text_err)?;
                    Ok(json!({}))
                }
                "group_admin_check" => {
                    let meta = client.groups().fetch_metadata(&chat()?).await.map_err(text_err)?;
                    let me = client.pn().map(|j| user(&j)).unwrap_or_default();
                    let mut admin = false;
                    for p in &meta.participants {
                        let phone = match &p.phone_number {
                            Some(pn) => Some(user(pn)),
                            None => crate::phone_of(client, &p.jid).await,
                        };
                        if phone.as_deref() == Some(me.as_str()) {
                            admin = p.is_admin();
                        }
                    }
                    Ok(json!({"admin": admin, "name": meta.subject, "size": meta.participants.len()}))
                }
                _ => return Err(String::new()),
            }
        }
        .await,
    )
    .filter(|r| !matches!(r, Err(e) if e.is_empty()))
}
