CREATE TABLE IF NOT EXISTS login_attempts(email TEXT PRIMARY KEY,fails INT,locked_until INT);
