---
name: web-app-testing
description: Comprehensive web application security testing including OWASP Top 10 vulnerabilities, authentication bypass, injection attacks, and business logic flaws.
version: "1.0.0"
author: TYGR Security
tags:
  - web
  - owasp
  - injection
  - authentication
task_types:
  - external
  - internal
tools:
  - nuclei
  - sqlmap
  - nikto
  - burp
  - ffuf
  - feroxbuster
requires:
  - external-recon
priority: 85
---

# Web Application Security Testing Skill

## Overview
This skill provides comprehensive web application security testing capabilities following OWASP Testing Guide v4.2 methodology.

## OWASP Top 10 2021 Testing

### A01: Broken Access Control
Test for:
- Insecure Direct Object References (IDOR)
- Privilege escalation
- Missing function-level access control
- Metadata manipulation (JWT, cookies)

```
# Test IDOR
GET /api/users/1/profile → GET /api/users/2/profile
# Test horizontal privilege escalation
Change user ID in session/token
```

### A02: Cryptographic Failures
Check for:
- Sensitive data in URLs
- Weak encryption algorithms
- Missing HTTPS
- Insecure TLS configurations

### A03: Injection
Test all injection vectors:

**SQL Injection**
```bash
sqlmap -u "https://target.com/page?id=1" --batch --risk=3 --level=5
```

**Command Injection**
```
; ls -la
| cat /etc/passwd
`whoami`
$(id)
```

**XSS (Cross-Site Scripting)**
```html
<script>alert('XSS')</script>
<img src=x onerror=alert('XSS')>
<svg onload=alert('XSS')>
javascript:alert('XSS')
```

### A04: Insecure Design
Review:
- Business logic flaws
- Missing rate limiting
- Predictable resource locations
- Insufficient workflow validation

### A05: Security Misconfiguration
Check:
- Default credentials
- Directory listing enabled
- Stack traces in errors
- Missing security headers

```bash
# Security headers check
curl -I https://target.com | grep -i "x-frame\|x-xss\|content-security\|strict-transport"
```

### A06: Vulnerable Components
- Identify frameworks and libraries
- Check for known CVEs
- Test for outdated dependencies

### A07: Authentication Failures
Test:
- Brute force protection
- Password policies
- Session management
- Credential stuffing

### A08: Software and Data Integrity Failures
Check:
- Unsigned updates
- Insecure deserialization
- CI/CD pipeline security

### A09: Security Logging Failures
Verify:
- Audit logging presence
- Log injection vulnerabilities
- Sensitive data in logs

### A10: Server-Side Request Forgery (SSRF)
```
# SSRF payloads
http://127.0.0.1:80
http://localhost:22
http://[::1]:80
http://169.254.169.254/latest/meta-data/
```

## Directory and File Discovery

```bash
# Common patterns
feroxbuster -u https://target.com -w /usr/share/wordlists/dirb/common.txt -x php,asp,aspx,jsp

# Backup files
ffuf -u https://target.com/FUZZ -w backup-files.txt -mc 200
```

## Authentication Testing

1. Test default credentials
2. Check for username enumeration
3. Test password reset functionality
4. Verify MFA implementation
5. Check session timeout
6. Test concurrent session handling

## API Security Testing
If API endpoints discovered:
- Test for broken object level authorization
- Check for mass assignment
- Test rate limiting
- Verify input validation

## Reporting
For each finding document:
- Vulnerability type and OWASP category
- Affected URL/endpoint
- Request/response evidence
- CVSS score
- Remediation steps
