#!/bin/bash
# =============================================================================
# CisoAI Security Toolkit Installation Script
# "Pimp-My-Kali" Style - Headless Container Edition
# =============================================================================
# This script is designed to be run during Docker build to pre-install
# all essential penetration testing and intelligence gathering tools.
#
# Usage: ./scripts/install-security-tools.sh
# =============================================================================

set -e  # Exit on any error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

log_info() { echo -e "${CYAN}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[✓]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[!]${NC} $1"; }
log_error() { echo -e "${RED}[✗]${NC} $1"; }

# =============================================================================
# APT-BASED TOOLS
# =============================================================================
install_apt_tools() {
    log_info "Installing APT-based security tools..."
    
    apt-get update && apt-get install -y --no-install-recommends \
        # === Network Scanning === #
        nmap \
        masscan \
        netcat-openbsd \
        tcpdump \
        net-tools \
        iputils-ping \
        dnsutils \
        whois \
        traceroute \
        # === Web Scanning === #
        nikto \
        dirb \
        # === Password Attacks === #
        hydra \
        # === Utilities === #
        curl \
        wget \
        git \
        jq \
        vim \
        unzip \
        # === SSL/TLS === #
        openssl \
        # === Development === #
        python3 \
        python3-pip \
        python3-venv \
        make \
        g++ \
        && rm -rf /var/lib/apt/lists/*
    
    log_success "APT tools installed"
}

# =============================================================================
# GO-BASED TOOLS (ProjectDiscovery Suite + More)
# =============================================================================
install_go_tools() {
    log_info "Installing Go-based security tools..."
    
    # Ensure Go is available
    export PATH=$PATH:/usr/local/go/bin:$HOME/go/bin
    export GOPATH=$HOME/go
    
    local GO_TOOLS=(
        # ProjectDiscovery Suite
        "github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest"
        "github.com/projectdiscovery/httpx/cmd/httpx@latest"
        "github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest"
        "github.com/projectdiscovery/naabu/v2/cmd/naabu@latest"
        "github.com/projectdiscovery/katana/cmd/katana@latest"
        "github.com/projectdiscovery/dnsx/cmd/dnsx@latest"
        "github.com/projectdiscovery/tlsx/cmd/tlsx@latest"
        "github.com/projectdiscovery/shuffledns/cmd/shuffledns@latest"
        "github.com/projectdiscovery/interactsh/cmd/interactsh-client@latest"
        # Web Fuzzing
        "github.com/ffuf/ffuf/v2@latest"
        "github.com/OJ/gobuster/v3@latest"
        # URL/Path Discovery
        "github.com/tomnomnom/waybackurls@latest"
        "github.com/lc/gau/v2/cmd/gau@latest"
        "github.com/hakluke/hakrawler@latest"
        "github.com/tomnomnom/unfurl@latest"
        "github.com/tomnomnom/anew@latest"
        # Parameter Discovery
        "github.com/tomnomnom/gf@latest"
        "github.com/s0md3v/uro@latest" 2>/dev/null || true
    )
    
    for tool in "${GO_TOOLS[@]}"; do
        tool_name=$(basename "${tool%@*}" | cut -d'/' -f1)
        log_info "  Installing: $tool_name"
        go install -v "$tool" 2>/dev/null || log_warn "Failed to install $tool_name"
    done
    
    # Move binaries to /usr/local/bin for global access
    cp -r $HOME/go/bin/* /usr/local/bin/ 2>/dev/null || true
    
    log_success "Go tools installed"
}

# =============================================================================
# PYTHON-BASED TOOLS
# =============================================================================
install_python_tools() {
    log_info "Installing Python-based security tools..."
    
    # Create virtual environment for tools
    python3 -m venv /opt/security-tools
    source /opt/security-tools/bin/activate
    
    pip install --no-cache-dir \
        sqlmap \
        dirsearch \
        wafw00f \
        arjun \
        requests \
        beautifulsoup4 \
        pycryptodome \
        impacket \
        2>/dev/null || log_warn "Some Python tools failed to install"
    
    # Create symlinks
    ln -sf /opt/security-tools/bin/sqlmap /usr/local/bin/sqlmap 2>/dev/null || true
    ln -sf /opt/security-tools/bin/dirsearch /usr/local/bin/dirsearch 2>/dev/null || true
    ln -sf /opt/security-tools/bin/wafw00f /usr/local/bin/wafw00f 2>/dev/null || true
    ln -sf /opt/security-tools/bin/arjun /usr/local/bin/arjun 2>/dev/null || true
    
    deactivate
    log_success "Python tools installed"
}

# =============================================================================
# NUCLEI TEMPLATES (Pre-download for instant availability)
# =============================================================================
install_nuclei_templates() {
    log_info "Pre-downloading Nuclei templates..."
    
    # Run as non-root user if available
    if id "cisoai" &>/dev/null; then
        su - cisoai -c "nuclei -update-templates" 2>/dev/null || log_warn "Nuclei templates download deferred"
    else
        nuclei -update-templates 2>/dev/null || log_warn "Nuclei templates download deferred"
    fi
    
    log_success "Nuclei templates ready"
}

# =============================================================================
# WORDLISTS (Essential for fuzzing)
# =============================================================================
install_wordlists() {
    log_info "Installing essential wordlists..."
    
    mkdir -p /usr/share/wordlists
    cd /usr/share/wordlists
    
    # SecLists (trimmed - most useful lists only)
    if [ ! -d "SecLists" ]; then
        git clone --depth 1 https://github.com/danielmiessler/SecLists.git 2>/dev/null || true
    fi
    
    # Common passwords
    if [ ! -f "rockyou.txt" ]; then
        curl -sL https://github.com/brannondorsey/naive-hashcat/releases/download/data/rockyou.txt -o rockyou.txt 2>/dev/null || true
    fi
    
    log_success "Wordlists installed"
}

# =============================================================================
# GF PATTERNS (For parameter discovery)
# =============================================================================
install_gf_patterns() {
    log_info "Installing GF patterns..."
    
    mkdir -p ~/.gf
    cd ~/.gf
    
    # Clone useful patterns
    git clone --depth 1 https://github.com/1ndianl33t/Gf-Patterns.git patterns 2>/dev/null || true
    cp patterns/*.json . 2>/dev/null || true
    rm -rf patterns
    
    log_success "GF patterns installed"
}

# =============================================================================
# VERIFICATION SCRIPT
# =============================================================================
create_verification_script() {
    log_info "Creating verification script..."
    
    cat > /usr/local/bin/verify-tools << 'VERIFY_EOF'
#!/bin/bash
# Tool Verification Script - Run at container startup or health check

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

REQUIRED_TOOLS=(
    "nmap"
    "nuclei"
    "httpx"
    "subfinder"
    "naabu"
    "ffuf"
    "gobuster"
    "nikto"
    "sqlmap"
)

OPTIONAL_TOOLS=(
    "katana"
    "dnsx"
    "waybackurls"
    "gau"
    "hakrawler"
    "hydra"
    "masscan"
)

echo "🛡️  CisoAI Security Toolkit Verification"
echo "========================================"

missing_required=0
missing_optional=0

echo ""
echo "Required Tools:"
for tool in "${REQUIRED_TOOLS[@]}"; do
    if command -v "$tool" &> /dev/null; then
        echo -e "  ${GREEN}✓${NC} $tool"
    else
        echo -e "  ${RED}✗${NC} $tool (MISSING)"
        ((missing_required++))
    fi
done

echo ""
echo "Optional Tools:"
for tool in "${OPTIONAL_TOOLS[@]}"; do
    if command -v "$tool" &> /dev/null; then
        echo -e "  ${GREEN}✓${NC} $tool"
    else
        echo -e "  ${RED}✗${NC} $tool"
        ((missing_optional++))
    fi
done

echo ""
echo "========================================"

if [ $missing_required -gt 0 ]; then
    echo -e "${RED}FAILED:${NC} $missing_required required tools missing"
    exit 1
else
    echo -e "${GREEN}PASSED:${NC} All required tools available"
    [ $missing_optional -gt 0 ] && echo "Note: $missing_optional optional tools unavailable"
    exit 0
fi
VERIFY_EOF

    chmod +x /usr/local/bin/verify-tools
    log_success "Verification script created at /usr/local/bin/verify-tools"
}

# =============================================================================
# TOOL MANIFEST (For runtime discovery)
# =============================================================================
create_tool_manifest() {
    log_info "Creating tool manifest..."
    
    cat > /opt/tool-manifest.json << 'MANIFEST_EOF'
{
  "version": "2.0.0",
  "buildDate": "BUILD_DATE_PLACEHOLDER",
  "categories": {
    "network": ["nmap", "masscan", "naabu", "dnsx"],
    "web": ["nuclei", "httpx", "nikto", "ffuf", "gobuster", "katana"],
    "recon": ["subfinder", "waybackurls", "gau", "hakrawler"],
    "exploitation": ["sqlmap", "hydra"],
    "ssl": ["tlsx", "openssl"]
  },
  "required": ["nmap", "nuclei", "httpx", "subfinder", "naabu", "ffuf", "nikto"],
  "optional": ["katana", "dnsx", "waybackurls", "gau", "masscan", "hydra"]
}
MANIFEST_EOF

    # Update build date
    sed -i "s/BUILD_DATE_PLACEHOLDER/$(date -u +%Y-%m-%dT%H:%M:%SZ)/" /opt/tool-manifest.json
    
    log_success "Tool manifest created at /opt/tool-manifest.json"
}

# =============================================================================
# MAIN EXECUTION
# =============================================================================
main() {
    log_info "Starting CisoAI Security Toolkit Installation..."
    echo ""
    
    install_apt_tools
    install_go_tools
    install_python_tools
    install_nuclei_templates
    # install_wordlists  # Uncomment for full wordlist support (adds ~1GB)
    install_gf_patterns
    create_verification_script
    create_tool_manifest
    
    echo ""
    log_success "============================================="
    log_success "CisoAI Security Toolkit Installation Complete"
    log_success "============================================="
    echo ""
    log_info "Run 'verify-tools' to check all tools are available"
}

# Run if executed directly
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main "$@"
fi
