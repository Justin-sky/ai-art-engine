FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git ripgrep \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g --no-audit --no-fund @openai/codex @anthropic-ai/claude-code \
        @agentclientprotocol/codex-acp @agentclientprotocol/claude-agent-acp \
    && npm cache clean --force
COPY dist/worker.cjs /opt/agent/worker.cjs
ENV HOME=/home/agent
USER node
WORKDIR /workspace
CMD ["node", "/opt/agent/worker.cjs"]
