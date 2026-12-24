# =============================================================================
# CisoAI Security Assessment Platform - FULLY LOADED Container
# =============================================================================
# FIXED: Python packages installed BEFORE Go binaries to prevent overwrites
# =============================================================================

FROM node:20-slim

ENV DEBIAN_FRONTEND=noninteractive

# =============================================================================
# PHASE 1: System Packages (APT)
# =============================================================================
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl wget git jq unzip ca-certificates gnupg sudo \
    nmap netcat-openbsd net-tools iputils-ping dnsutils whois traceroute \
    hydra \
    python3 python3-pip python3-venv perl ruby \
    build-essential libssl-dev libffi-dev \
    openssl \
    && rm -rf /var/lib/apt/lists/*

# =============================================================================
# PHASE 2: Python Security Tools (BEFORE Go binaries to avoid overwrites)
# Note: We do NOT install 'httpx' pip package as it conflicts with ProjectDiscovery httpx
# =============================================================================
RUN pip3 install --no-cache-dir --break-system-packages \
    dirsearch \
    wafw00f \
    arjun \
    pyjwt \
    httpie \
    awscli \
    scapy \
    || true

# Install sqlmap from git with proper python3 wrapper
RUN git clone --depth 1 https://github.com/sqlmapproject/sqlmap.git /opt/sqlmap && \
    echo '#!/bin/bash' > /usr/local/bin/sqlmap && \
    echo 'exec python3 /opt/sqlmap/sqlmap.py "$@"' >> /usr/local/bin/sqlmap && \
    chmod +x /usr/local/bin/sqlmap

# Internal/AD and Cloud tools (these don't conflict with Go binaries)
RUN pip3 install --no-cache-dir --break-system-packages \
    netexec 2>/dev/null || pip3 install --no-cache-dir --break-system-packages crackmapexec 2>/dev/null || true

RUN pip3 install --no-cache-dir --break-system-packages impacket || true
RUN pip3 install --no-cache-dir --break-system-packages enum4linux-ng 2>/dev/null || true
RUN pip3 install --no-cache-dir --break-system-packages ldapdomaindump 2>/dev/null || true
RUN pip3 install --no-cache-dir --break-system-packages scoutsuite 2>/dev/null || true
RUN pip3 install --no-cache-dir --break-system-packages prowler 2>/dev/null || true

WORKDIR /tmp

# =============================================================================
# PHASE 3: ProjectDiscovery Suite (Pre-built Go binaries - AFTER Python)
# These MUST come after Python installs to avoid being overwritten
# =============================================================================

# Nuclei - Vulnerability Scanner (CRITICAL)
RUN curl -sL https://github.com/projectdiscovery/nuclei/releases/download/v3.3.8/nuclei_3.3.8_linux_amd64.zip -o nuclei.zip && \
    unzip -q nuclei.zip -d /usr/local/bin && rm nuclei.zip || true

# httpx - HTTP Toolkit (CRITICAL) - Must come AFTER Python installs
RUN curl -sL https://github.com/projectdiscovery/httpx/releases/download/v1.7.4/httpx_1.7.4_linux_amd64.zip -o httpx.zip && \
    unzip -oq httpx.zip -d /usr/local/bin && rm httpx.zip && \
    chmod +x /usr/local/bin/httpx || true

# subfinder - Subdomain Discovery
RUN curl -sL https://github.com/projectdiscovery/subfinder/releases/download/v2.6.8/subfinder_2.6.8_linux_amd64.zip -o subfinder.zip && \
    unzip -q subfinder.zip -d /usr/local/bin && rm subfinder.zip || true

# naabu - Port Scanner
RUN curl -sL https://github.com/projectdiscovery/naabu/releases/download/v2.3.3/naabu_2.3.3_linux_amd64.zip -o naabu.zip && \
    unzip -q naabu.zip -d /usr/local/bin && rm naabu.zip || true

# katana - Web Crawler
RUN curl -sL https://github.com/projectdiscovery/katana/releases/download/v1.1.0/katana_1.1.0_linux_amd64.zip -o katana.zip && \
    unzip -q katana.zip -d /usr/local/bin && rm katana.zip || true

# dnsx - DNS Toolkit
RUN curl -sL https://github.com/projectdiscovery/dnsx/releases/download/v1.2.1/dnsx_1.2.1_linux_amd64.zip -o dnsx.zip && \
    unzip -q dnsx.zip -d /usr/local/bin && rm dnsx.zip || true

# tlsx - TLS/SSL Scanner
RUN curl -sL https://github.com/projectdiscovery/tlsx/releases/download/v1.1.7/tlsx_1.1.7_linux_amd64.zip -o tlsx.zip && \
    unzip -q tlsx.zip -d /usr/local/bin && rm tlsx.zip || true

# =============================================================================
# PHASE 4: Fuzzing & Directory Discovery Tools
# =============================================================================

# ffuf - Fast Web Fuzzer (CRITICAL)
RUN curl -sL https://github.com/ffuf/ffuf/releases/download/v2.1.0/ffuf_2.1.0_linux_amd64.tar.gz -o ffuf.tar.gz && \
    tar -xzf ffuf.tar.gz -C /usr/local/bin ffuf && rm ffuf.tar.gz || true

# gobuster - Directory/DNS/S3 Bruteforcer
RUN curl -sL https://github.com/OJ/gobuster/releases/download/v3.6.0/gobuster_Linux_x86_64.tar.gz -o gobuster.tar.gz && \
    tar -xzf gobuster.tar.gz -C /usr/local/bin gobuster && rm gobuster.tar.gz || true

# feroxbuster - Fast Content Discovery
RUN curl -sL https://github.com/epi052/feroxbuster/releases/download/v2.10.4/x86_64-linux-feroxbuster.zip -o feroxbuster.zip && \
    unzip -q feroxbuster.zip -d /usr/local/bin && chmod +x /usr/local/bin/feroxbuster && rm feroxbuster.zip || true

# =============================================================================
# PHASE 5: URL & Endpoint Discovery
# =============================================================================

# waybackurls - Fetch URLs from Wayback Machine
RUN curl -sL https://github.com/tomnomnom/waybackurls/releases/download/v0.1.0/waybackurls-linux-amd64-0.1.0.tgz -o waybackurls.tgz && \
    tar -xzf waybackurls.tgz -C /usr/local/bin && rm waybackurls.tgz || true

# gau - Get All URLs
RUN curl -sL https://github.com/lc/gau/releases/download/v2.2.4/gau_2.2.4_linux_amd64.tar.gz -o gau.tar.gz && \
    tar -xzf gau.tar.gz -C /usr/local/bin gau && rm gau.tar.gz || true

# =============================================================================
# PHASE 6: Web Vulnerability Scanners
# =============================================================================

# Nikto - Web Server Scanner
RUN git clone --depth 1 https://github.com/sullo/nikto.git /opt/nikto && \
    ln -sf /opt/nikto/program/nikto.pl /usr/local/bin/nikto && \
    chmod +x /opt/nikto/program/nikto.pl || true

# testssl.sh - SSL/TLS Testing
RUN git clone --depth 1 https://github.com/drwetter/testssl.sh.git /opt/testssl && \
    ln -sf /opt/testssl/testssl.sh /usr/local/bin/testssl && \
    chmod +x /opt/testssl/testssl.sh || true

# =============================================================================
# PHASE 7: API Security Tools  
# =============================================================================

# Kiterunner - API Endpoint Discovery
RUN curl -sL https://github.com/assetnote/kiterunner/releases/download/v1.0.2/kiterunner_1.0.2_linux_amd64.tar.gz -o kr.tar.gz && \
    tar -xzf kr.tar.gz -C /usr/local/bin kr && rm kr.tar.gz || true

# =============================================================================
# PHASE 8: Wordlists
# =============================================================================
RUN mkdir -p /usr/share/wordlists && \
    curl -sL https://raw.githubusercontent.com/danielmiessler/SecLists/master/Discovery/Web-Content/common.txt -o /usr/share/wordlists/common.txt && \
    curl -sL https://raw.githubusercontent.com/danielmiessler/SecLists/master/Discovery/DNS/subdomains-top1million-5000.txt -o /usr/share/wordlists/subdomains-top5000.txt || true

# =============================================================================
# PHASE 9: Pre-download Nuclei Templates
# =============================================================================
RUN nuclei -update-templates 2>/dev/null || true

# =============================================================================
# PHASE 10: Verification Script
# =============================================================================
RUN printf '#!/bin/bash\n\
    echo "CisoAI Security Toolkit - Battle Ready Check"\n\
    echo "============================================="\n\
    echo "RECON:"; for t in subfinder naabu dnsx whois dig nmap; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "WEB:"; for t in nuclei httpx nikto katana ffuf gobuster feroxbuster; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "EXPLOIT:"; for t in sqlmap hydra; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "SSL:"; for t in testssl tlsx openssl; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "URL:"; for t in waybackurls gau; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "INTERNAL:"; for t in netexec impacket-secretsdump; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "CLOUD:"; for t in aws prowler; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "API:"; for t in kr arjun; do command -v $t >/dev/null && echo -n "[OK]$t " || echo -n "[X]$t "; done; echo ""\n\
    echo "============================================="\n\
    ' > /usr/local/bin/verify-tools && chmod +x /usr/local/bin/verify-tools

# =============================================================================
# PHASE 11: Application Setup
# =============================================================================
WORKDIR /app
COPY package*.json ./

# Install ALL dependencies (production=false ensures devDeps for TypeScript)
RUN npm ci --include=dev 2>/dev/null || npm install

COPY prisma ./prisma/
RUN npx prisma generate 2>/dev/null || true

COPY . .

# Build TypeScript - this MUST succeed
RUN npm run build

# Remove devDependencies after build to reduce image size
RUN npm prune --omit=dev

# =============================================================================
# FINAL CONFIGURATION
# =============================================================================
ENV NODE_ENV=production \
    TOOLS_PREINSTALLED=true \
    PATH="/usr/local/bin:$PATH"

EXPOSE 3000

CMD ["npm", "start"]

LABEL com.cisoai.mode="fully-loaded" \
    com.cisoai.tools="nuclei,httpx,subfinder,naabu,katana,dnsx,tlsx,ffuf,gobuster,feroxbuster,waybackurls,gau,nikto,testssl,sqlmap,hydra,netexec,impacket,prowler,scoutsuite,arjun,kiterunner"
