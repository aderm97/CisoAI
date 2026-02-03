---
name: source-code-review
description: Comprehensive source code security review for identifying vulnerabilities in application code. Supports multiple languages including Python, JavaScript, TypeScript, Java, Go, C/C++, and Rust. Uses Claude Opus 4 for highest accuracy.
version: "1.0.0"
author: TYGR Security
tags:
  - sast
  - code-review
  - secure-coding
  - vulnerability
task_types:
  - code-review
tools:
  - semgrep
  - gitleaks
  - bandit
  - eslint-security
  - sonarqube
priority: 95
---

# Source Code Security Review Skill

## Overview
This skill provides methodology for comprehensive source code security review. Uses AI-powered analysis combined with static analysis tools to identify vulnerabilities with high accuracy and low false positives.

**Note**: This skill is designed to work with Claude Opus 4 for maximum accuracy in security analysis.

## Review Methodology

### Phase 1: Codebase Reconnaissance
1. Understand application architecture
2. Identify entry points (APIs, user inputs)
3. Map data flow
4. Identify sensitive operations
5. Review dependencies

### Phase 2: Automated Scanning
```bash
# Semgrep for multi-language analysis
semgrep scan --config auto --config p/security-audit

# Gitleaks for secrets detection
gitleaks detect --source . --verbose

# Python-specific (Bandit)
bandit -r . -f json -o bandit_results.json

# JavaScript/TypeScript
npm audit
eslint --ext .js,.ts . --rulesdir security-rules/
```

### Phase 3: Manual Review Focus Areas

## Vulnerability Categories

### 1. Injection Vulnerabilities

#### SQL Injection
```python
# VULNERABLE
query = f"SELECT * FROM users WHERE id = {user_input}"
cursor.execute(query)

# SECURE
cursor.execute("SELECT * FROM users WHERE id = %s", (user_input,))
```

```javascript
// VULNERABLE
const query = `SELECT * FROM users WHERE id = ${userId}`;
await db.query(query);

// SECURE
const query = 'SELECT * FROM users WHERE id = $1';
await db.query(query, [userId]);
```

#### Command Injection
```python
# VULNERABLE
os.system(f"ping {user_input}")
subprocess.call(f"echo {user_input}", shell=True)

# SECURE
subprocess.run(["ping", "-c", "4", validated_ip], shell=False)
```

```javascript
// VULNERABLE
exec(`ls ${userInput}`);

// SECURE
execFile('ls', [validatedPath]);
```

#### XSS (Cross-Site Scripting)
```javascript
// VULNERABLE
element.innerHTML = userInput;
document.write(userInput);

// SECURE
element.textContent = userInput;
// Or use DOMPurify
element.innerHTML = DOMPurify.sanitize(userInput);
```

### 2. Authentication & Session Management

#### Weak Password Handling
```python
# VULNERABLE
password_hash = hashlib.md5(password.encode()).hexdigest()

# SECURE
import bcrypt
password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(12))
```

#### Insecure Session
```javascript
// VULNERABLE
document.cookie = `session=${token}`;

// SECURE
document.cookie = `session=${token}; Secure; HttpOnly; SameSite=Strict`;
```

### 3. Cryptographic Issues

```python
# VULNERABLE - Weak algorithm
from Crypto.Cipher import DES
cipher = DES.new(key, DES.MODE_ECB)

# SECURE - Strong algorithm
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
cipher = Cipher(algorithms.AES256(key), modes.GCM(iv))
```

```javascript
// VULNERABLE - Predictable random
const token = Math.random().toString(36);

// SECURE - Cryptographic random
const token = crypto.randomBytes(32).toString('hex');
```

### 4. Access Control

#### Insecure Direct Object Reference (IDOR)
```python
# VULNERABLE
@app.get("/api/users/{user_id}/profile")
def get_profile(user_id: int):
    return db.get_user(user_id)

# SECURE
@app.get("/api/users/{user_id}/profile")
def get_profile(user_id: int, current_user = Depends(get_current_user)):
    if user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(403)
    return db.get_user(user_id)
```

### 5. Sensitive Data Exposure

#### Hardcoded Secrets
```python
# VULNERABLE
API_KEY = "sk-1234567890abcdef"
DB_PASSWORD = "supersecret"

# SECURE
API_KEY = os.environ.get("API_KEY")
DB_PASSWORD = os.environ.get("DB_PASSWORD")
```

#### Logging Sensitive Data
```python
# VULNERABLE
logger.info(f"User login: {username}, password: {password}")

# SECURE
logger.info(f"User login: {username}")
```

### 6. Deserialization

```python
# VULNERABLE
import pickle
data = pickle.loads(user_input)

# SECURE
import json
data = json.loads(user_input)
```

```java
// VULNERABLE
ObjectInputStream ois = new ObjectInputStream(untrustedInput);
Object obj = ois.readObject();

// SECURE - Use allowlist
ObjectInputFilter filter = ObjectInputFilter.Config.createFilter(
    "com.example.SafeClass;!*"
);
```

### 7. Path Traversal

```python
# VULNERABLE
file_path = f"/uploads/{user_filename}"
with open(file_path, 'rb') as f:
    return f.read()

# SECURE
safe_name = secure_filename(user_filename)
file_path = os.path.join(UPLOAD_DIR, safe_name)
if not file_path.startswith(UPLOAD_DIR):
    raise ValueError("Invalid path")
```

### 8. Server-Side Request Forgery (SSRF)

```python
# VULNERABLE
url = request.args.get('url')
response = requests.get(url)

# SECURE
from urllib.parse import urlparse
parsed = urlparse(url)
if parsed.netloc not in ALLOWED_HOSTS:
    raise ValueError("URL not allowed")
if parsed.scheme not in ('http', 'https'):
    raise ValueError("Scheme not allowed")
```

## Language-Specific Checks

### Python
- [ ] No `eval()` or `exec()` with user input
- [ ] No `pickle` with untrusted data
- [ ] YAML safe_load() used
- [ ] No shell=True in subprocess
- [ ] Proper exception handling

### JavaScript/TypeScript
- [ ] No `eval()` or `Function()` with user input
- [ ] No `innerHTML` with unsanitized data
- [ ] No prototype pollution vulnerabilities
- [ ] Proper async error handling
- [ ] No regex DoS (ReDoS)

### Java
- [ ] No ObjectInputStream with untrusted data
- [ ] PreparedStatement for SQL
- [ ] No Runtime.exec() with user input
- [ ] Proper exception handling
- [ ] No XXE vulnerabilities

### Go
- [ ] No template injection
- [ ] Proper error handling
- [ ] Race condition checks
- [ ] Memory safety

### Rust
- [ ] Unsafe block review
- [ ] No unchecked unwrap() on user input
- [ ] Proper error propagation

## Dependency Analysis

```bash
# Check for known vulnerabilities
# Python
pip-audit

# JavaScript
npm audit
yarn audit

# Java
mvn dependency-check:check

# General
snyk test
```

## Reporting Template

For each finding provide:

```yaml
finding:
  id: VULN-001
  title: SQL Injection in User Search
  severity: critical
  cvss: 9.8
  cwe: CWE-89
  file: src/api/users.py
  line: 45-48
  code_snippet: |
    query = f"SELECT * FROM users WHERE name LIKE '%{search}%'"
  description: |
    User-controlled input is directly concatenated into SQL query
    without parameterization, allowing SQL injection attacks.
  exploitation: |
    Input: ' OR '1'='1
    Result: Returns all users from database
  remediation: |
    Use parameterized queries:
    cursor.execute("SELECT * FROM users WHERE name LIKE %s", (f"%{search}%",))
  references:
    - https://owasp.org/www-community/attacks/SQL_Injection
```

## Quality Gates

### Blocking (Critical/High)
- SQL/Command/Code injection
- Hardcoded credentials
- Authentication bypass
- Arbitrary file operations
- Deserialization vulnerabilities

### Warning (Medium)
- Missing input validation
- Verbose error messages
- Missing security headers
- Weak cryptography

### Informational (Low)
- Code quality issues
- Missing documentation
- Deprecated functions
