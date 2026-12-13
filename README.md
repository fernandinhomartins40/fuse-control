# Fuse Control

Super painel de gestão das aplicações Fuse: catálogo, saúde das VPS e contêineres, uptime e SSL dos domínios, status do GitHub Actions e alertas. Plano completo no documento "Fuse Control — Plano do Super Painel".

- **No ar:** https://painel.fuseagencia.com.br (VPS B, 72.60.10.108, contêiner `fuse-control-web` em 127.0.0.1:3710).
- **Deploy:** só pelo GitHub Actions (`.github/workflows/deploy.yml`), a cada push na `main`.
- **Agente:** `agent/` é instalado pelo workflow nas duas VPS (systemd timer, a cada minuto). Só lê `docker ps`, disco e RAM e envia ao painel.
- **Catálogo:** `apps.json`. Para incluir ou tirar um app, edite e faça push.

## Módulo Campanhas (fork do Zap Fuse)

- Código em `services/campanhas`, importado do repositório `zapfuselink` com `git subtree` (histórico preservado). O Zap Fuse original foi migrado para cá em 11/12/2026 e desligado.
- Roda no contêiner `fuse-control-campanhas`, sem porta publicada; o painel faz proxy de `/campanhas/*` e assina cada requisição (header `X-Fuse-Auth`, HMAC com validade de 60s). Sem cadastro nem login próprios: todos entram como o usuário "admin" do serviço.
- Links públicos (`/campanhas/u/...` descadastro, `/campanhas/pub/...` mídia para a Meta, `/campanhas/hooks/...`) passam sem login.
- Público "Usuários de um app": o serviço chama `GET /internal/audiences/:appId` no painel, que busca os usuários ativos com telefone pelo conector Fuse Admin v1.
- Trazer novidades do Zap Fuse: `git subtree pull --prefix services/campanhas https://github.com/fernandinhomartins40/zapfuselink.git main`.

## Secrets do repositório

| Secret | Uso |
| --- | --- |
| `FUSE_CONTROL_DEPLOY_SSH_KEY` | Chave SSH do Actions para as VPS A e B |
| `AGENT_TOKEN` | Token que o agente usa para enviar dados |
| `SETUP_TOKEN` | Link de primeiro acesso (`/setup?token=...`); não serve mais depois que o admin existe |
| `CAMPANHAS_SSO_SECRET` | Segredo (32+ caracteres) que o painel usa para assinar o acesso ao módulo Campanhas e que o serviço usa para chamar o painel |
| `PONTE_TOKEN` | Chave (48+ caracteres) do túnel do codefuse: o PC conecta em `wss://.../api/ponte` e o menu Projetos mostra as telas dele. Cópia no Gerenciador de Credenciais do PC (serviço `codefuse`, conta `ponte`) |
| `GH_TOKEN` | Opcional. Token só leitura de Actions para mostrar o último workflow de cada app |

## Rodar local

```bash
npm install
npm test
AGENT_TOKEN=$(openssl rand -hex 24) SETUP_TOKEN=teste npm start   # http://localhost:3000/setup?token=teste
```
