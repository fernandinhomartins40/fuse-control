# connector-kit

Implementação de referência do contrato [Fuse Admin v1](../docs/fuse-admin-v1.md) para apps Express.

- `fuse-admin-express.js`: middleware sem dependências. Confere a assinatura HMAC, recusa pedidos com mais de 5 minutos e encaminha cada rota para os handlers que o app fornece. Copie o arquivo para o app.
- Exemplo de uso e lista de handlers no topo do arquivo; o teste `test/connector.test.js` monta um app falso completo com ele.
