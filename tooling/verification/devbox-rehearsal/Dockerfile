FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends systemd systemd-sysv dbus dbus-user-session libpam-systemd openssh-server ca-certificates procps socat curl tmux \
 && apt-get clean
ARG DEVBOX_USER=rehearsal
RUN useradd --create-home --home-dir /home/${DEVBOX_USER} --shell /bin/bash ${DEVBOX_USER} \
 && mkdir -p /var/lib/systemd/linger && touch /var/lib/systemd/linger/${DEVBOX_USER} \
 && mkdir -p /home/${DEVBOX_USER}/.ssh && chmod 700 /home/${DEVBOX_USER}/.ssh \
 && chown -R ${DEVBOX_USER}:${DEVBOX_USER} /home/${DEVBOX_USER} \
 && printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\nUsePAM yes\n' > /etc/ssh/sshd_config.d/rehearsal.conf \
 && systemctl enable ssh \
 && systemctl mask systemd-firstboot.service systemd-udevd.service getty.target console-getty.service
COPY rosetta-sandbox.conf /etc/systemd/system/service.d/rehearsal-rosetta.conf
COPY rosetta-sandbox.conf /etc/systemd/user/service.d/rehearsal-rosetta.conf
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
