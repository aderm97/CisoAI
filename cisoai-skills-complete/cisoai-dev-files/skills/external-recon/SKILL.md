---
name: external-recon
description: External network reconnaissance and information gathering for perimeter security assessments. Includes DNS enumeration, subdomain discovery, service identification, and OSINT techniques.
version: "1.0.0"
author: TYGR Security
tags:
  - reconnaissance
  - external
  - osint
  - enumeration
task_types:
  - external
  - red-team
  - osint
tools:
  - nmap
  - nuclei
  - amass
  - subfinder
  - httpx
priority: 90
---

# External Reconnaissance Skill

## Overview
This skill provides comprehensive external reconnaissance capabilities for security assessments. Use this skill when conducting external penetration tests, red team engagements, or security audits of internet-facing assets.

## Methodology

### Phase 1: Passive Reconnaissance
Start with passive techniques that don't directly interact with the target:

1. **DNS Analysis**
   - Enumerate DNS records (A, AAAA, MX, NS, TXT, CNAME)
   - Check for DNS zone transfers
   - Identify mail servers and SPF/DKIM/DMARC records

2. **OSINT Gathering**
   - Search certificate transparency logs
   - Check historical DNS records
   - Search code repositories for leaked credentials
   - Analyze social media presence

3. **Subdomain Enumeration**
   - Use passive sources (crt.sh, SecurityTrails, etc.)
   - Dictionary-based subdomain bruteforcing
   - Permutation-based discovery

### Phase 2: Active Reconnaissance
Active scanning with direct target interaction:

1. **Host Discovery**
   ```bash
   nmap -sn -PE -PP -PS21,22,23,25,80,443,3389 <target_range>
   ```

2. **Port Scanning**
   - Quick scan: Top 1000 ports
   - Full scan: All 65535 ports (when authorized)
   - Service version detection

3. **Service Identification**
   ```bash
   nmap -sV -sC -A -p- <target>
   ```

### Phase 3: Vulnerability Identification
Identify potential vulnerabilities in discovered services:

1. **Web Application Discovery**
   - Identify web servers and frameworks
   - Check for common vulnerabilities
   - Directory bruteforcing

2. **Vulnerability Scanning**
   ```bash
   nuclei -u <target> -severity critical,high,medium
   ```

## Output Format
For each discovered asset, document:
- IP address and hostname
- Open ports and services
- Service versions
- Potential vulnerabilities
- Risk assessment

## Important Considerations
- Always verify scope before scanning
- Respect rate limits to avoid detection
- Document all activities with timestamps
- Report critical findings immediately
