---
name: nmap-scanner
version: "1.0.0"
description: |
  Network port scanner and service detection using nmap.
  Supports TCP/UDP scanning, service version detection, and OS fingerprinting.

category: recon
tags:
  - network
  - port-scanning
  - service-detection
  - reconnaissance

docker:
  image: instrumentisto/nmap:latest
  capabilities:
    - NET_RAW
  memory_limit: 512m
  cpu_limit: 1.0

timeout: 300  # 5 minutes

input_schema:
  type: object
  required:
    - target
  properties:
    target:
      type: string
      description: Target IP address, hostname, or CIDR range
      examples:
        - "192.168.1.1"
        - "example.com"
        - "10.0.0.0/24"
    
    ports:
      type: string
      default: "1-1000"
      description: Port specification (e.g., "22,80,443" or "1-1000")
    
    scan_type:
      type: string
      enum:
        - "-sS"  # TCP SYN scan (stealth)
        - "-sT"  # TCP connect scan
        - "-sU"  # UDP scan
        - "-sV"  # Version detection
        - "-sC"  # Script scan
      default: "-sS"
      description: Type of scan to perform
    
    timing:
      type: string
      enum:
        - "-T0"  # Paranoid (very slow)
        - "-T1"  # Sneaky
        - "-T2"  # Polite
        - "-T3"  # Normal
        - "-T4"  # Aggressive
        - "-T5"  # Insane (fast)
      default: "-T3"
      description: Timing template
    
    additional_flags:
      type: array
      items:
        type: string
      description: Additional nmap flags
      examples:
        - ["-A", "--script=vuln"]
        - ["-O", "--osscan-guess"]

output_schema:
  type: object
  properties:
    hosts:
      type: array
      items:
        type: object
        properties:
          ip:
            type: string
          hostname:
            type: string
          status:
            type: string
            enum: ["up", "down"]
          ports:
            type: array
            items:
              type: object
              properties:
                port:
                  type: integer
                protocol:
                  type: string
                state:
                  type: string
                service:
                  type: string
                version:
                  type: string

examples:
  - name: Quick TCP scan
    input:
      target: "192.168.1.1"
      ports: "22,80,443"
      scan_type: "-sS"
    expected_output: |
      Starting Nmap scan...
      Discovered open ports: 22/tcp, 80/tcp, 443/tcp

  - name: Full version detection
    input:
      target: "example.com"
      ports: "1-65535"
      scan_type: "-sV"
      timing: "-T4"
    expected_output: |
      Full port scan with version detection...

parsing:
  format: xml
  command_template: |
    nmap {scan_type} {timing} -p {ports} -oX - {additional_flags} {target}
---

# Nmap Network Scanner

Nmap ("Network Mapper") is a free and open source utility for network discovery and security auditing.

## Capabilities

- **Port Scanning**: Discover open ports on target hosts
- **Service Detection**: Identify services running on ports
- **Version Detection**: Determine software versions
- **OS Fingerprinting**: Identify operating systems
- **Script Scanning**: Run NSE scripts for vulnerability detection

## Usage Examples

### Basic Port Scan
```bash
nmap -sS -p 1-1000 192.168.1.1
```

### Version Detection
```bash
nmap -sV -sC 192.168.1.1
```

### Full Assessment
```bash
nmap -A -T4 -p- 192.168.1.1
```

## Security Considerations

- Requires NET_RAW capability for SYN scans
- May trigger IDS/IPS alerts
- Respect rate limits on target networks
- Always verify scope authorization
