/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Strict Input Validation & Sanitization Utility for Provider & Host Configurations
 * Prevents treating shell scripts, curl commands, API tokens, Docker URLs, and IP addresses as interchangeable values.
 */

export interface HostValidationResult {
  valid: boolean;
  host?: string;
  cleanHost?: string;
  port?: number;
  error?: string;
}

export interface DockerUrlValidationResult {
  valid: boolean;
  url?: string;
  normalizedUrl?: string;
  error?: string;
  isPlain2375Warning?: boolean;
}

export class ConfigValidator {
  /**
   * Validate an Android Cloud Host IP or Domain
   * Strictly enforces IP/hostname format and blocks shell commands, curl scripts, URLs, and metacharacters.
   */
  public static validateHost(rawInput: unknown): HostValidationResult {
    if (!rawInput || typeof rawInput !== 'string') {
      return { valid: false, error: 'Host IP address or domain name is required.' };
    }

    const trimmed = rawInput.trim();

    // 1. Detect if the user pasted a shell script or curl command
    if (
      trimmed.startsWith('curl') ||
      trimmed.startsWith('wget') ||
      trimmed.startsWith('sudo') ||
      trimmed.startsWith('bash') ||
      trimmed.startsWith('sh ') ||
      trimmed.includes('|') ||
      trimmed.includes(';') ||
      trimmed.includes('&&') ||
      trimmed.includes('sudo ')
    ) {
      return {
        valid: false,
        error:
          'Invalid Host: You entered a shell command or script instead of an IP address. The setup script must be executed in your cloud server terminal, while this field requires only the server IP address (e.g., 129.151.10.20).',
      };
    }

    // 2. Detect if user pasted a full URL
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return {
        valid: false,
        error:
          'Invalid Host: You entered a Web URL with protocol prefix (http/https). Please enter only the IP address (e.g., 129.151.10.20) or domain name.',
      };
    }

    // 3. Detect invalid characters (spaces, quotes, brackets, control chars)
    if (/[\s'"<>`\\]/.test(trimmed)) {
      return {
        valid: false,
        error: 'Invalid Host: Host contains spaces or invalid characters. Enter a clean IP (e.g. 129.151.10.20) or hostname.',
      };
    }

    // 4. Split host and optional port
    let hostPart = trimmed;
    let portPart: number | undefined = undefined;

    if (trimmed.includes(':')) {
      const parts = trimmed.split(':');
      if (parts.length === 2) {
        hostPart = parts[0];
        const parsedPort = parseInt(parts[1], 10);
        if (isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          return { valid: false, error: `Invalid port number: '${parts[1]}'. Must be between 1 and 65535.` };
        }
        portPart = parsedPort;
      } else {
        return { valid: false, error: 'Invalid host format. Use hostname:port or just hostname.' };
      }
    }

    // 5. Validate IPv4 address or RFC 1123 hostname
    const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
    const hostnameRegex = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

    const isIpv4 = ipv4Regex.test(hostPart);
    const isHostname = hostnameRegex.test(hostPart);

    if (!isIpv4 && !isHostname) {
      return {
        valid: false,
        error: `Invalid Host '${hostPart}'. Must be a valid IPv4 address (e.g. 129.151.10.20) or valid domain name.`,
      };
    }

    return {
      valid: true,
      host: hostPart,
      cleanHost: hostPart,
      port: portPart || 5555,
    };
  }

  /**
   * Validate Docker Remote API Endpoint URL
   */
  public static validateDockerEndpoint(rawInput: unknown): DockerUrlValidationResult {
    if (!rawInput || typeof rawInput !== 'string') {
      return { valid: false, error: 'Docker endpoint URL is required.' };
    }

    const trimmed = rawInput.trim();

    if (
      trimmed.startsWith('curl') ||
      trimmed.startsWith('bash') ||
      trimmed.includes('|') ||
      trimmed.includes(';') ||
      trimmed.includes('sudo')
    ) {
      return {
        valid: false,
        error:
          'Invalid Docker Endpoint: You entered a shell command instead of a Docker REST API URL. Expected format: https://my-vps.com:2376',
      };
    }

    let urlToTest = trimmed;
    if (!urlToTest.startsWith('http://') && !urlToTest.startsWith('https://')) {
      urlToTest = `https://${urlToTest}`;
    }

    try {
      const parsed = new URL(urlToTest);
      const isPlain2375 = parsed.protocol === 'http:' && parsed.port === '2375';
      return {
        valid: true,
        url: parsed.origin,
        normalizedUrl: parsed.origin,
        isPlain2375Warning: isPlain2375,
      };
    } catch {
      return {
        valid: false,
        error: 'Invalid URL format for Docker Remote endpoint. Example: https://129.151.10.20:2376',
      };
    }
  }

  /**
   * Validate OCI API Credentials completeness
   */
  public static validateOciCredentials(cfg: Record<string, any>): { valid: boolean; missing: string[] } {
    const missing: string[] = [];
    if (!cfg.tenancyOcid || typeof cfg.tenancyOcid !== 'string' || !cfg.tenancyOcid.startsWith('ocid1.tenancy.oc1.')) {
      missing.push('Tenancy OCID (must start with ocid1.tenancy.oc1..)');
    }
    if (!cfg.userOcid || typeof cfg.userOcid !== 'string' || !cfg.userOcid.startsWith('ocid1.user.oc1.')) {
      missing.push('User OCID (must start with ocid1.user.oc1..)');
    }
    if (!cfg.fingerprint || typeof cfg.fingerprint !== 'string' || !cfg.fingerprint.includes(':')) {
      missing.push('API Key Fingerprint (e.g. 20:3b:97:13:...)');
    }
    if (!cfg.privateKey || typeof cfg.privateKey !== 'string' || !cfg.privateKey.includes('KEY-----')) {
      missing.push('RSA Private Key (PEM format beginning with -----BEGIN RSA PRIVATE KEY-----)');
    }
    if (!cfg.region || typeof cfg.region !== 'string' || cfg.region.trim().length === 0) {
      missing.push('Oracle Cloud Region (e.g. us-ashburn-1, eu-frankfurt-1)');
    }
    return {
      valid: missing.length === 0,
      missing,
    };
  }
}
