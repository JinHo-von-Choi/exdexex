# SSH server for the integration test (see ../setup.sh). The user "tester" signs in with the
# test key (authorized_keys, made by setup.sh) or the password "test-password".
FROM debian:bookworm-slim
RUN apt-get update -qq \
    && apt-get install -y -qq --no-install-recommends openssh-server tmux procps zsh \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /run/sshd
RUN useradd -m -s /bin/bash tester && echo 'tester:test-password' | chpasswd
COPY authorized_keys /home/tester/.ssh/authorized_keys
RUN chown -R tester:tester /home/tester/.ssh \
    && chmod 700 /home/tester/.ssh \
    && chmod 600 /home/tester/.ssh/authorized_keys
RUN printf 'PasswordAuthentication yes\nKbdInteractiveAuthentication yes\nUsePAM yes\nAllowTcpForwarding yes\nGatewayPorts no\n' > /etc/ssh/sshd_config.d/test.conf
CMD ["/usr/sbin/sshd", "-D", "-e"]
