# Motor do WhatsApp (Rust). Mesma base Debian da imagem final, para a glibc bater.
FROM rust:1-bookworm AS build
WORKDIR /motor
# Dependências primeiro: mudar só o src/ não recompila tudo.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

FROM scratch
COPY --from=build /motor/target/release/zapfuse-motor /zapfuse-motor
