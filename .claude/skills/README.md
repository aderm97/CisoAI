# TYGRsecurity Skills Documentation

Claude Code automatically loads skills from `.claude/skills/` when working in this project. Each skill provides specialized security testing capabilities.

---

## 🎯 Bug Bounty Skill
**Location:** `.claude/skills/bugbounty/SKILL.md`

Fast, high-impact vulnerability hunting focused on bounty-paying bugs.

### Focus Areas
- P1 Critical: RCE, SQLi, Auth Bypass
- P2 High: SSRF, IDOR, File Upload
- P3 Medium: Stored XSS, Open Redirect

### Sample Prompts
```
claude "Bug bounty hunt on https://target.com - find critical vulns fast"

claude "Run bug bounty scan on https://api.example.com focusing on SQLi and RCE"

claude "Hunt for SSRF and IDOR on https://app.target.com"

claude "Quick bug bounty recon on https://beta.target.com - 10 minutes max"

claude "Find authentication bypass vulnerabilities on https://login.target.com"
```

---

## 🛡️ VAPT Security Assessment Skill
**Location:** `.claude/skills/vapt/SKILL.md`

Professional VAPT methodology with zero false positives.

### Focus Areas
- Reconnaissance & enumeration
- Vulnerability scanning with Nuclei
- Manual validation with PoC
- Structured finding documentation

### Sample Prompts
```
claude "Conduct VAPT assessment on https://target.com with comprehensive depth"

claude "Run security assessment on https://staging.app.com - validate all findings"

claude "VAPT scan of https://api.target.com - document findings with CVSS scores"

claude "Perform penetration test on https://target.com following OWASP methodology"

claude "Security audit of https://portal.company.com - generate executive report"
```

---

## 🔌 API Security Testing Skill
**Location:** `.claude/skills/api-security/SKILL.md`

OWASP API Top 10 testing with focus on modern API vulnerabilities.

### Focus Areas
- BOLA/IDOR (Broken Object Level Authorization)
- Authentication & JWT attacks
- Mass assignment & injection
- GraphQL exploitation
- Rate limiting & resource exhaustion

### Sample Prompts
```
claude "Test API security on https://api.target.com/v2 - focus on BOLA and auth"

claude "GraphQL security assessment on https://target.com/graphql"

claude "JWT vulnerability testing on https://api.target.com - check for none algorithm"

claude "API fuzzing on https://api.target.com/users - test for IDOR"

claude "Check rate limiting and mass assignment on https://api.target.com"
```

---

## 🌐 Web App VAPT Mastery Skill
**Location:** `.claude/skills/webapp-vapt/SKILL.md`

Comprehensive web application testing with ffuf fuzzing and 250+ suspicious parameters.

### Focus Areas
- Parameter discovery & fuzzing
- High-value "sus_params" targeting
- Directory brute-forcing
- Authentication testing
- Business logic flaws

### Sample Prompts
```
claude "Fuzz https://target.com for hidden parameters and endpoints"

claude "Test all suspicious parameters on https://app.target.com for injection"

claude "Run ffuf directory scan on https://target.com with common wordlists"

claude "Web app assessment on https://portal.target.com - test auth and session"

claude "Find hidden endpoints and debug parameters on https://api.target.com"
```

---

## 🔓 PwnWiki Post-Exploitation Skill
**Location:** `.claude/skills/pwnwiki/SKILL.md`

Post-exploitation cheat sheet for privilege escalation, persistence, and pivoting.

### Focus Areas
- Linux/Windows privilege escalation
- Persistence mechanisms
- Pivoting & lateral movement
- Credential harvesting
- File transfer techniques

### Sample Prompts
```
claude "I have a shell on a Linux box - help me escalate to root"

claude "Windows privilege escalation - I have a low-priv shell on Win10"

claude "Set up persistence on this Linux server - cron and SSH keys"

claude "I need to pivot through this compromised host to reach 10.0.0.0/24"

claude "How do I dump credentials from this Windows domain controller?"

claude "Help me maintain access after reboot on this Windows machine"

claude "Find SUID binaries and check sudo permissions for privesc"
```

---

## Combined Workflow Examples

### Full Bug Bounty Flow
```bash
# 1. Recon with bug bounty skill
claude "Bug bounty recon on https://target.com - find attack surface"

# 2. Test specific vulns
claude "Test SQLi on the search parameter at https://target.com/search"

# 3. Validate and document
claude "Validate this SQLi and create bug bounty report with PoC"
```

### Full Pentest Flow
```bash
# 1. External assessment
claude "VAPT assessment on https://target.com - comprehensive"

# 2. After getting shell
claude "Post-exploitation on this Linux box - escalate and persist"

# 3. Pivot internally
claude "Set up SSH tunnel to pivot to internal network 192.168.1.0/24"

# 4. Generate report
claude "Create professional pentest report with all findings"
```

### API-Focused Flow
```bash
# 1. API discovery
claude "Discover all API endpoints on https://target.com"

# 2. OWASP API testing
claude "Test OWASP API Top 10 on https://api.target.com/v2"

# 3. Deep dive
claude "Exploit BOLA on /api/users/{id} endpoint"
```

---

## Quick Reference

| Need | Skill | Command |
|------|-------|---------|
| Fast bounty hunting | bugbounty | `claude "Bug bounty on TARGET"` |
| Full assessment | vapt | `claude "VAPT assessment on TARGET"` |
| API testing | api-security | `claude "API security test on TARGET"` |
| Web fuzzing | webapp-vapt | `claude "Fuzz TARGET for vulns"` |
| Got a shell | pwnwiki | `claude "Privesc on Linux/Windows"` |
| Need persistence | pwnwiki | `claude "Maintain access on TARGET"` |
| Lateral movement | pwnwiki | `claude "Pivot through TARGET"` |
| Cloud buckets | cloud-security | `claude "Enumerate S3 for TARGET"` |
| AWS metadata | cloud-security | `claude "SSRF to AWS metadata"` |
| Cloud IAM | cloud-security | `claude "Cloud security audit"` |
| Docker escape | container-security | `claude "Escape this container"` |
| Kubernetes | container-security | `claude "K8s security audit"` |
| AD attacks | internal-pentest | `claude "AD attack path enum"` |
| Pass-the-hash | internal-pentest | `claude "Lateral movement options"` |
| Android APK | mobile-security | `claude "Analyze APK for vulns"` |
| iOS IPA | mobile-security | `claude "iOS app security test"` |
| SSL pinning | mobile-security | `claude "Bypass SSL pinning"` |
