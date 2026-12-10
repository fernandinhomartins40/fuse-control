# Contrato Fuse Admin v1

Cada app expõe as mesmas rotas sob `/fuse-admin/v1`. O Fuse Control chama essas rotas para listar usuários, ver métricas, agir sobre contas e ler assinaturas. O app continua funcionando sozinho; o painel só consulta e pede ações.

## Configuração

| Onde | O quê |
| --- | --- |
| `apps.json` do painel | `"connector": "https://<base do app>"` no item do app |
| Secrets do painel | `FUSE_KEY_<ID>` com o id em maiúsculas e `-` trocado por `_` (ex.: `FUSE_KEY_KONDIFY`, `FUSE_KEY_FUSE_ACESSO`) |
| Ambiente do app | `FUSE_ADMIN_KEY` com o mesmo valor (mínimo 32 caracteres; gere com `openssl rand -hex 32`) |

## Assinatura

Toda chamada leva dois headers:

- `X-Fuse-Timestamp`: horário em milissegundos desde 1970 (unix ms).
- `X-Fuse-Signature`: `hex(HMAC-SHA256(chave, ts + "\n" + MÉTODO + "\n" + caminhoComQuery + "\n" + corpoCru))`.

`caminhoComQuery` começa em `/fuse-admin/v1` (ex.: `/fuse-admin/v1/users?q=ana&per_page=20`). Em GET, `corpoCru` é vazio. O app responde **401** se o horário estiver a mais de 5 minutos (300000 ms) do relógio dele ou se a assinatura não bater; a comparação usa tempo constante.

## Rotas

| Rota | Método | Resposta |
| --- | --- | --- |
| `/capabilities` | GET | `{version:"1", app:"<id>", features:[...]}`; features é um subconjunto de `health`, `metrics`, `users`, `actions`, `pending`, `billing`, `campaigns` |
| `/health` | GET | `{ok:true, version, checks:{db:"ok"\|"fail", ...}}` |
| `/metrics/summary?from=ISO&to=ISO` | GET | `{signups, active_daily, active_monthly, paying, revenue_cents, currency:"BRL"}` |
| `/users?q=&status=&page=1&per_page=50` | GET | `{total, page, users:[User]}` |
| `/users/:id` | GET | `{user:User, extra:{}}`; 404 se não existir |
| `/users/pending` | GET | `{users:[User]}` |
| `/users/:id/actions` | POST | corpo `{action, plan?, reason, actor}` → `{ok:true, user:User}`; 400 se a ação não for suportada |
| `/billing/subscriptions?status=` | GET | `{subscriptions:[Subscription]}` |
| `/campaigns` | GET | `{campaigns:[...]}` (fase 4, opcional) |

- **User:** `{id:string, name, email, phone|null, plan|null, status:"active"|"pending"|"blocked", created_at:ISO}`
- **Subscription:** `{user_id, plan, status:"active"|"past_due"|"canceled"|"trialing", amount_cents, currency, interval:"month"|"year", current_period_end:ISO|null}`
- **Ações:** `approve`, `block`, `unblock`, `set_plan` (exige `plan`), `reset_access`. `reason` é obrigatório; `actor` é o e-mail de quem pediu no painel. O app grava o próprio log da ação.
- **Erros:** `{error:"mensagem"}` com status 4xx/5xx.
- **Dados mínimos:** nunca devolver senha, hash, token ou documento.

## Como integrar um app

1. Copie `connector-kit/fuse-admin-express.js` para o app (Express). Em outra stack, siga a assinatura e as rotas acima.
2. Escreva os handlers com as consultas do banco do app: `getUsers`, `getUser`, `getPending`, `runAction`, `getMetrics`, `getSubscriptions`, `health`. Só implemente o que o app tem; as features anunciadas saem dos handlers existentes.
3. Monte antes do `express.json()`:
   ```js
   const fuseAdmin = require('./fuse-admin-express');
   app.use('/fuse-admin/v1', fuseAdmin({ key: process.env.FUSE_ADMIN_KEY, appId: 'kondify', version: pkg.version, handlers }));
   ```
4. Gere a chave, coloque `FUSE_ADMIN_KEY` no ambiente do app e o mesmo valor no secret `FUSE_KEY_<ID>` do repositório fuse-control.
5. Preencha `"connector"` no `apps.json` do painel e faça o deploy dos dois.
6. Confira em **Usuários** e **Métricas** do painel; toda ação aparece em **Auditoria**.

Pedido para o Claude ao abrir o app: “implemente o Fuse Admin v1 neste app seguindo docs/fuse-admin-v1.md do repositório fuse-control”.
