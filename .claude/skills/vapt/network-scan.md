---
name: network-scan
description: "Comprehensive network scanning and enumeration methodology"
agents: [vapt, red-team]
tools: [nmap, masscan, responder]
phases:
  - host-discovery
  - port-scanning
  - service-enumeration
  - vulnerability-detection
version: "1.0"
---

# Network Scanning Skill

This skill provides a structured methodology for comprehensive network reconnaissance and vulnerability scanning during security assessments.

## Prerequisites

- Authorized scope document
- Network access to target ranges
- Appropriate tooling permissions
- Output directory for results

## Phase 1: Host Discovery

### Objective
Identify all live hosts within the target scope before detailed scanning.

### Methodology

#### Step 1.1: ICMP Discovery
```bash
# Basic ping sweep
nmap -sn -PE <target_range>
```

#### Step 1.2: ARP Discovery (Local Networks)
```bash
# ARP scan for local network discovery
nmap -sn -PR <target_range>
```

#### Step 1.3: TCP SYN Discovery
```bash
# TCP SYN ping to common ports
nmap -sn -PS21,22,23,25,80,443,445,3389,8080 <target_range>
```

#### Step 1.4: UDP Discovery
```bash
# UDP ping to common services
nmap -sn -PU53,67,68,69,123,161,500 <target_range>
```

#### Step 1.5: Combined Discovery
```bash
# Comprehensive host discovery
nmap -sn -PE -PP -PS21,22,23,25,80,443,445,3389 -PA80,443 -PU53,161 <target_range>
```

### Expected Outputs
- List of live hosts with IP addresses
- Response types (ICMP, TCP, ARP)
- MAC addresses (local networks)

### Validation Criteria
- [ ] All subnets in scope have been scanned
- [ ] Results documented with timestamps
- [ ] No scope violations detected

---

## Phase 2: Port Scanning

### Objective
Identify open ports and network services on discovered hosts.

### Methodology

#### Step 2.1: Quick Initial Scan
```bash
# Top 1000 ports, fast scan
nmap -F -T4 --open <target_list>
```

#### Step 2.2: Full TCP Port Scan
```bash
# All 65535 TCP ports
nmap -p- -T4 --min-rate=10000 --open <target>

# For stealth (slower but less detectable)
nmap -p- -sS -T2 --max-retries=2 <target>
```

#### Step 2.3: UDP Port Scan
```bash
# Top UDP ports
nmap -sU --top-ports 100 --open <target>

# Critical UDP services
nmap -sU -p53,67,68,69,123,161,162,500,514,1900,4500 <target>
```

#### Step 2.4: Protocol-Specific Scans
```bash
# SCTP scan (if applicable)
nmap -sY -p<ports> <target>

# IP protocol scan
nmap -sO <target>
```

### Expected Outputs
- Open TCP ports per host
- Open UDP ports per host
- Port states (open, filtered, closed)

### Validation Criteria
- [ ] TCP scan completed on all hosts
- [ ] UDP scan completed on critical hosts
- [ ] Results correlated with host list

---

## Phase 3: Service Enumeration

### Objective
Identify services, versions, and potential vulnerabilities on open ports.

### Methodology

#### Step 3.1: Service Version Detection
```bash
# Version detection with default scripts
nmap -sV -sC -p<ports> <target>

# Aggressive version detection
nmap -sV --version-intensity 9 -p<ports> <target>
```

#### Step 3.2: OS Detection
```bash
# OS fingerprinting
nmap -O --osscan-guess <target>

# Combined with version detection
nmap -O -sV -p<ports> <target>
```

#### Step 3.3: Service-Specific Enumeration

##### Web Services (80, 443, 8080, 8443)
```bash
nmap -sV --script=http-title,http-headers,http-methods,http-enum -p80,443,8080,8443 <target>
```

##### SMB Services (139, 445)
```bash
nmap --script=smb-os-discovery,smb-security-mode,smb-protocols,smb2-security-mode -p139,445 <target>
```

##### SSH Service (22)
```bash
nmap --script=ssh-auth-methods,ssh2-enum-algos -p22 <target>
```

##### DNS Service (53)
```bash
nmap --script=dns-nsid,dns-service-discovery,dns-zone-transfer -p53 <target>
```

##### Database Services
```bash
# MySQL (3306)
nmap --script=mysql-info,mysql-enum -p3306 <target>

# MSSQL (1433)
nmap --script=ms-sql-info,ms-sql-config -p1433 <target>

# PostgreSQL (5432)
nmap --script=pgsql-info -p5432 <target>
```

##### RDP Service (3389)
```bash
nmap --script=rdp-enum-encryption,rdp-ntlm-info -p3389 <target>
```

### Expected Outputs
- Service versions for each open port
- OS identification
- Service configurations
- Potential security issues

### Validation Criteria
- [ ] All open ports have service identification
- [ ] OS detection attempted on all hosts
- [ ] Service-specific scripts run on relevant ports

---

## Phase 4: Vulnerability Detection

### Objective
Identify known vulnerabilities and misconfigurations in discovered services.

### Methodology

#### Step 4.1: Nmap Vulnerability Scripts
```bash
# General vulnerability scan
nmap --script vuln -p<ports> <target>

# Specific vulnerability categories
nmap --script "vuln and safe" -p<ports> <target>
```

#### Step 4.2: CVE-Specific Scanning
```bash
# Check for specific critical CVEs
nmap --script=smb-vuln-ms17-010,smb-vuln-ms08-067 -p445 <target>

# SSL/TLS vulnerabilities
nmap --script=ssl-heartbleed,ssl-poodle,ssl-dh-params -p443 <target>
```

#### Step 4.3: Authentication Testing
```bash
# Check for anonymous/default access
nmap --script=ftp-anon,smb-enum-shares -p21,445 <target>

# Brute force check (be careful with this)
nmap --script=ssh-brute --script-args userdb=users.txt,passdb=pass.txt -p22 <target>
```

#### Step 4.4: Configuration Issues
```bash
# Check security headers
nmap --script=http-security-headers -p80,443 <target>

# SSL/TLS configuration
nmap --script=ssl-enum-ciphers -p443 <target>
```

### Expected Outputs
- Identified CVEs with severity
- Misconfiguration findings
- Default credential discoveries
- SSL/TLS weaknesses

### Validation Criteria
- [ ] Vulnerability scripts run on all services
- [ ] Results validated (no false positives in report)
- [ ] CVE references documented

---

## Result Consolidation

### Output Files
```
results/
├── discovery/
│   ├── live_hosts.txt
│   └── discovery_scan.xml
├── ports/
│   ├── tcp_ports.xml
│   ├── udp_ports.xml
│   └── open_ports_summary.txt
├── services/
│   ├── service_versions.xml
│   └── os_detection.xml
├── vulnerabilities/
│   ├── vuln_scan.xml
│   └── findings_summary.md
└── consolidated_report.json
```

### Finding Prioritization
1. **Critical**: Exploitable without authentication, RCE potential
2. **High**: Requires some access, significant data exposure
3. **Medium**: Limited impact, requires specific conditions
4. **Low**: Informational, best practice recommendations

### Next Steps
After completing this skill:
1. Proceed to web application testing (if web services found)
2. Perform credential testing (if permitted)
3. Conduct exploitation (if authorized)
4. Generate initial findings report

---

## Common Issues & Troubleshooting

### Scan Performance
- Use `--min-rate` for faster scans on reliable networks
- Reduce timing with `-T2` on unstable networks
- Segment large ranges into smaller chunks

### False Positives
- Verify version detection manually
- Cross-reference CVEs with actual versions
- Test vulnerabilities before reporting

### Network Issues
- Check for IDS/IPS interference
- Verify firewall rules allow scanning
- Use alternative ports if blocked

### Stealth Considerations
- Use fragmentation: `-f`
- Decoy scanning: `-D RND:10`
- Source port modification: `-g 53`
