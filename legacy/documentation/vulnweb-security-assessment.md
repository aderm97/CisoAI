# Security Assessment Report: testphp.vulnweb.com

**Assessment Date:** 2025-12-17
**Target:** http://testphp.vulnweb.com/
**Assessment Type:** Web Application Penetration Testing
**Methodology:** OWASP Testing Guide
**Performed By:** Claude Code (Automated Security Testing)

---

## Executive Summary

A comprehensive security assessment was conducted on testphp.vulnweb.com, an intentionally vulnerable web application designed for security testing. The assessment identified **7 critical and high-severity vulnerabilities** across multiple OWASP Top 10 categories, including SQL Injection, Cross-Site Scripting (XSS), and Local File Inclusion (LFI).

### Risk Summary
- **CRITICAL:** 2 findings
- **HIGH:** 3 findings
- **MEDIUM:** 1 finding
- **LOW/INFO:** 1 finding

---

## Technical Details

### Technology Stack
- **Web Server:** nginx/1.19.0
- **Application Server:** PHP 5.6.40-38+ubuntu20.04.1
- **Database:** MySQL (inferred from error messages)
- **Framework:** Custom PHP application

---

## Findings

### 1. SQL Injection (CRITICAL)
**CVSS Score:** 9.8 (Critical)
**CWE-89:** Improper Neutralization of Special Elements used in an SQL Command

**Affected Parameters:**
- `http://testphp.vulnweb.com/artists.php?artist=`
- `http://testphp.vulnweb.com/listproducts.php?cat=`

**Evidence:**
```bash
# Test: Single quote injection
$ curl "http://testphp.vulnweb.com/artists.php?artist=1'"

Response:
Error: You have an error in your SQL syntax; check the manual that
corresponds to your MySQL server version for the right syntax to use
near ''' at line 1
```

**Impact:**
- Complete database compromise
- Unauthorized data access and modification
- Potential server compromise via SQL commands (xp_cmdshell, INTO OUTFILE)
- Authentication bypass
- Data exfiltration

**Remediation:**
1. Use parameterized queries/prepared statements
2. Implement input validation and sanitization
3. Apply principle of least privilege to database accounts
4. Implement Web Application Firewall (WAF)

**Example Secure Code (PHP PDO):**
```php
$stmt = $pdo->prepare("SELECT * FROM artists WHERE id = ?");
$stmt->execute([$_GET['artist']]);
```

---

### 2. Local File Inclusion (LFI) (CRITICAL)
**CVSS Score:** 9.1 (Critical)
**CWE-22:** Improper Limitation of a Pathname to a Restricted Directory

**Affected Parameter:**
- `http://testphp.vulnweb.com/showimage.php?file=`

**Evidence:**
```bash
# Test: Directory traversal to read /etc/passwd
$ curl "http://testphp.vulnweb.com/showimage.php?file=../../etc/passwd"

Response:
root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/bin/sh
[... full /etc/passwd contents ...]
```

**Impact:**
- Reading sensitive system files (/etc/passwd, /etc/shadow, config files)
- Exposure of application source code and credentials
- Potential Remote Code Execution via PHP wrapper attacks (php://input, data://)
- Access to database configuration files

**Remediation:**
1. Use whitelist of allowed files instead of user input
2. Implement strict input validation (no ../, no absolute paths)
3. Use basename() to strip directory components
4. Store files outside web root with indirect references

**Example Secure Code:**
```php
$allowed_files = ['image1.jpg', 'image2.jpg', 'logo.png'];
$file = basename($_GET['file']);
if (in_array($file, $allowed_files)) {
    readfile("/var/www/images/" . $file);
}
```

---

### 3. Reflected Cross-Site Scripting (XSS) (HIGH)
**CVSS Score:** 7.1 (High)
**CWE-79:** Improper Neutralization of Input During Web Page Generation

**Affected Parameter:**
- `http://testphp.vulnweb.com/search.php` (POST parameter: searchFor)

**Evidence:**
```bash
# Test: Script injection in search
$ curl -d "searchFor=<script>alert(1)</script>" \
  "http://testphp.vulnweb.com/search.php?test=query"

Response:
<h2 id='pageName'>searched for: <script>alert(1)</script></h2>
```

**Impact:**
- Session hijacking via cookie theft
- Credential harvesting
- Phishing attacks
- Malware distribution
- Account takeover
- Keylogging

**Remediation:**
1. HTML entity encode all user input on output
2. Implement Content Security Policy (CSP) headers
3. Use framework-provided XSS protection (e.g., htmlspecialchars() in PHP)
4. Validate input against expected formats

**Example Secure Code:**
```php
$search = htmlspecialchars($_POST['searchFor'], ENT_QUOTES, 'UTF-8');
echo "<h2>searched for: " . $search . "</h2>";
```

---

### 4. Hardcoded Test Credentials Exposure (HIGH)
**CVSS Score:** 7.5 (High)
**CWE-798:** Use of Hard-coded Credentials

**Location:** `http://testphp.vulnweb.com/login.php`

**Evidence:**
The login page displays:
```
Username: test
Password: test
```

**Impact:**
- Unauthorized access to user accounts
- Privilege escalation if test account has elevated permissions
- Potential access to sensitive data
- Session hijacking opportunities

**Remediation:**
1. Remove all hardcoded credentials
2. Implement proper authentication mechanisms
3. Use environment variables for test credentials
4. Implement account lockout after failed attempts
5. Add multi-factor authentication (MFA)

---

### 5. Outdated and Vulnerable Software (HIGH)
**CVSS Score:** 7.3 (High)
**CWE-1035:** Using Components with Known Vulnerabilities

**Identified Versions:**
- PHP 5.6.40 (End of Life: December 31, 2018)
- nginx 1.19.0 (Released: May 26, 2020)

**Evidence:**
```bash
$ curl -I http://testphp.vulnweb.com/

Server: nginx/1.19.0
X-Powered-By: PHP/5.6.40-38+ubuntu20.04.1+deb.sury.org+1
```

**Known Vulnerabilities (PHP 5.6.40):**
- CVE-2019-11043: PHP-FPM Remote Code Execution
- CVE-2019-11042: Buffer over-read in exif processing
- Multiple other security vulnerabilities

**Impact:**
- Remote Code Execution
- Denial of Service
- Information Disclosure
- Various exploitation vectors via known CVEs

**Remediation:**
1. Upgrade PHP to latest supported version (8.x)
2. Update nginx to latest stable version
3. Implement automated patching and update processes
4. Subscribe to security advisories

---

### 6. Missing Security Headers (MEDIUM)
**CVSS Score:** 5.3 (Medium)
**CWE-693:** Protection Mechanism Failure

**Missing Headers:**
- Content-Security-Policy (CSP)
- X-Frame-Options
- Strict-Transport-Security (HSTS)
- X-Content-Type-Options
- Referrer-Policy
- Permissions-Policy

**Evidence:**
```bash
$ curl -I http://testphp.vulnweb.com/

Server: nginx/1.19.0
X-Powered-By: PHP/5.6.40-38+ubuntu20.04.1+deb.sury.org+1
# No security headers present
```

**Impact:**
- Clickjacking attacks (no X-Frame-Options)
- Man-in-the-middle attacks (no HSTS)
- XSS exploitation facilitated (no CSP)
- MIME-type confusion attacks (no X-Content-Type-Options)

**Remediation:**
Add the following headers to nginx configuration:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; object-src 'none';" always;
add_header X-Frame-Options "DENY" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
```

---

### 7. Information Disclosure (LOW)
**CVSS Score:** 3.7 (Low)
**CWE-200:** Exposure of Sensitive Information

**Disclosed Information:**
- Server version (nginx/1.19.0)
- PHP version (5.6.40)
- Full server path (/hj/var/www/showimage.php)

**Impact:**
- Aids attackers in reconnaissance
- Reveals attack surface
- Facilitates targeted exploitation

**Remediation:**
1. Remove X-Powered-By header
2. Configure nginx to hide version: `server_tokens off;`
3. Disable PHP error display in production
4. Use custom error pages

---

## Attack Surface Summary

### Identified Entry Points
1. `artists.php?artist=` - SQL Injection
2. `listproducts.php?cat=` - SQL Injection
3. `search.php` (searchFor parameter) - XSS
4. `showimage.php?file=` - Local File Inclusion
5. `comment.php?aid=` - Potential SQL Injection
6. `guestbook.php` - Potential Stored XSS
7. `login.php` - Authentication issues
8. `AJAX/index.php` - Potential AJAX vulnerabilities

### Testing Scope
- **Pages Tested:** 10+
- **Parameters Tested:** 15+
- **Vulnerabilities Found:** 7
- **Critical/High Findings:** 5

---

## Recommendations

### Immediate Actions (Critical - 24-48 hours)
1. **Patch SQL Injection vulnerabilities** - Implement parameterized queries
2. **Fix Local File Inclusion** - Implement file access controls and whitelist
3. **Remove hardcoded credentials** - Implement secure credential management

### Short-term Actions (1-2 weeks)
1. **Remediate XSS vulnerabilities** - Implement output encoding
2. **Upgrade PHP and nginx** - Update to supported versions
3. **Implement security headers** - Add CSP, HSTS, X-Frame-Options

### Long-term Actions (1-3 months)
1. **Implement Web Application Firewall (WAF)**
2. **Conduct comprehensive code review**
3. **Implement security training for developers**
4. **Establish secure SDLC practices**
5. **Implement automated security testing in CI/CD**
6. **Conduct regular penetration testing**

---

## Testing Methodology

### Reconnaissance
- HTTP header analysis
- Technology fingerprinting
- Directory and file enumeration
- robots.txt analysis

### Vulnerability Testing
- SQL Injection testing (error-based, union-based)
- XSS testing (reflected, stored)
- Path traversal and LFI testing
- Authentication testing
- Security misconfiguration checks

### Tools and Techniques
- Manual testing with curl
- HTTP header analysis
- Source code review (client-side)
- Parameter fuzzing

---

## Conclusion

The assessment of testphp.vulnweb.com revealed multiple critical security vulnerabilities that pose significant risks. The identified issues span across the OWASP Top 10 and require immediate remediation.

**Key Takeaways:**
1. Input validation is completely absent or inadequate
2. Output encoding is not implemented
3. Security headers are missing
4. Software is severely outdated
5. Sensitive information is exposed

This application demonstrates common web security flaws and serves as an excellent learning resource for security testing. All identified vulnerabilities should be addressed following secure coding practices and the remediation guidance provided in this report.

---

## References

- OWASP Top 10: https://owasp.org/www-project-top-ten/
- OWASP Testing Guide: https://owasp.org/www-project-web-security-testing-guide/
- CWE Top 25: https://cwe.mitre.org/top25/
- PHP Security Best Practices: https://www.php.net/manual/en/security.php
- NIST Vulnerability Database: https://nvd.nist.gov/

---

**Report Generated:** 2025-12-17
**Assessment Tool:** Claude Code (Native Security Testing)
**Target:** http://testphp.vulnweb.com/
