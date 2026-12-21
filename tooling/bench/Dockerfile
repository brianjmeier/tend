FROM debian:bookworm-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends openssh-server ca-certificates procps && mkdir -p /run/sshd && useradd -m -s /bin/sh bench && passwd -d bench && rm -f /etc/ssh/ssh_host_* && rm -rf /var/lib/apt/lists/*
