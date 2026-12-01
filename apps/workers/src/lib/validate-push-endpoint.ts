/**
 * SSRF mitigation for pushEndpoint URLs (FIX-1 / CSO audit).
 *
 * Allows only https:// scheme and rejects bare IPs or hostnames that resolve
 * to loopback, link-local, private, CGNAT, unspecified, or multicast ranges,
 * including IPv6 equivalents and IPv4-mapped IPv6 literals. DNS-based SSRF
 * (CNAME -> private IP) requires egress firewall rules at the Cloudflare
 * account level.
 */

type ValidationOk = { valid: true };
type ValidationFail = { valid: false; reason: string };

export type PushEndpointValidationResult = ValidationOk | ValidationFail;

const PRIVATE_IP_PATTERNS: Array<{ label: string; re: RegExp }> = [
  // Unspecified 0.0.0.0/8
  { label: "unspecified", re: /^0\.\d{1,3}\.\d{1,3}\.\d{1,3}$/ },
  // Loopback 127.0.0.0/8
  { label: "loopback", re: /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/ },
  // CGNAT 100.64.0.0/10 (100.64–100.127)
  { label: "CGNAT (100.64/10)", re: /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/ },
  // Link-local 169.254.0.0/16
  { label: "link-local", re: /^169\.254\.\d{1,3}\.\d{1,3}$/ },
  // Private 10.0.0.0/8
  { label: "private (10/8)", re: /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/ },
  // Private 172.16.0.0/12 (172.16–172.31)
  {
    label: "private (172.16/12)",
    re: /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/,
  },
  // Private 192.168.0.0/16
  { label: "private (192.168/16)", re: /^192\.168\.\d{1,3}\.\d{1,3}$/ },
  // Multicast 224.0.0.0/4 (224–239)
  { label: "multicast", re: /^(22[4-9]|23\d)\.\d{1,3}\.\d{1,3}\.\d{1,3}$/ },
];

const BLOCKED_IPV6_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "loopback", re: /^(::1|0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,3}1)$/ },
  { label: "unspecified", re: /^(::|0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4})$/ },
  { label: "link-local", re: /^fe[89ab][0-9a-f]:/ },
  { label: "unique-local", re: /^f[cd][0-9a-f]{2}:/ },
  { label: "IPv4-mapped", re: /^::ffff:/ },
  { label: "multicast", re: /^ff[0-9a-f]{2}:/ },
];

const BLOCKED_HOSTNAMES: Array<{ hostname: string; reason: string }> = [
  { hostname: "localhost", reason: "pushEndpoint hostname 'localhost' is not allowed" },
  {
    hostname: "metadata.google.internal",
    reason: "pushEndpoint hostname 'metadata.google.internal' is not allowed",
  },
  {
    hostname: "metadata.azure.com",
    reason: "pushEndpoint hostname 'metadata.azure.com' is not allowed",
  },
  {
    hostname: "169.254.169.254",
    reason: "pushEndpoint resolves to a link-local address, which is not allowed",
  },
];

function checkBlockedHostname(hostname: string): PushEndpointValidationResult | null {
  for (const entry of BLOCKED_HOSTNAMES) {
    if (hostname === entry.hostname) {
      return { valid: false, reason: entry.reason };
    }
  }

  if (hostname.endsWith(".local") || hostname.endsWith(".localhost")) {
    return {
      valid: false,
      reason: "pushEndpoint hostnames ending in .local or .localhost are not allowed",
    };
  }

  return null;
}

function checkBlockedIpLiteral(hostname: string): PushEndpointValidationResult | null {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    const ipv6 = hostname.slice(1, -1);
    const match = BLOCKED_IPV6_PATTERNS.find(({ re }) => re.test(ipv6));
    return match
      ? {
          valid: false,
          reason: `pushEndpoint resolves to an IPv6 ${match.label} address, which is not allowed`,
        }
      : null;
  }

  const match = PRIVATE_IP_PATTERNS.find(({ re }) => re.test(hostname));
  return match
    ? {
        valid: false,
        reason: `pushEndpoint resolves to a ${match.label} address, which is not allowed`,
      }
    : null;
}

export function validatePushEndpoint(url: string): PushEndpointValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { valid: false, reason: "pushEndpoint is not a valid URL" };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "pushEndpoint must use the https:// scheme" };
  }

  const hostname = parsed.hostname.toLowerCase();
  return checkBlockedHostname(hostname) ?? checkBlockedIpLiteral(hostname) ?? { valid: true };
}
