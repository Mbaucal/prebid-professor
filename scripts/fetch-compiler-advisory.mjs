/** Fixed public advisory transport; no offline/cache fallback or request logging. */
export const COMPILER_ADVISORY_ID = 'GHSA-6jpm-p5cq-9q44';
export const COMPILER_ADVISORY_URL = 'https://api.github.com/advisories/' + COMPILER_ADVISORY_ID;

// Keep the step-scoped Actions token out of npm/compiler subprocess environments.
export function takeCompilerAdvisoryToken(env) {
  const token = env.GITHUB_TOKEN;
  delete env.GITHUB_TOKEN;
  return token;
}

function responseDiagnostics(response, authenticated, token) {
  const headers = {};
  for (const [name, pattern] of [
    ['x-github-request-id', /^[A-Za-z0-9:-]{1,128}$/],
    ['x-ratelimit-limit', /^\d{1,13}$/],
    ['x-ratelimit-remaining', /^\d{1,13}$/],
    ['x-ratelimit-reset', /^\d{1,13}$/],
    ['x-ratelimit-resource', /^[a-z-]{1,32}$/],
    ['retry-after', /^\d{1,13}$/],
  ]) {
    const value = response.headers.get(name);
    if (typeof value === 'string' && pattern.test(value) && !(token && value.includes(token))) headers[name] = value;
  }
  const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
  return {url: COMPILER_ADVISORY_URL, authenticated, outcome: 'http-response', status, headers};
}

export async function fetchCompilerAdvisory({token, fetchImpl = globalThis.fetch, writeDiagnostics = async () => {}} = {}) {
  if ((token !== undefined && typeof token !== 'string') || (typeof token === 'string' && /[\u0000-\u0020\u007f]/.test(token))) {
    throw Error('Invalid compiler advisory authentication configuration.');
  }
  const authenticated = typeof token === 'string' && token.length > 0;
  const headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'active-compiler-security-review', 'X-GitHub-Api-Version': '2022-11-28'};
  if (authenticated) headers.Authorization = 'Bearer ' + token;
  let response;
  try {
    response = await fetchImpl(COMPILER_ADVISORY_URL, {headers, redirect: 'error', signal: AbortSignal.timeout(30000)});
  } catch {
    await writeDiagnostics({url: COMPILER_ADVISORY_URL, authenticated, outcome: 'transport-error', status: null, headers: {}});
    throw Error('Current upstream compiler advisory request failed; cannot recognize backport.');
  }
  const diagnostics = responseDiagnostics(response, authenticated, token);
  await writeDiagnostics(diagnostics);
  if (!response.ok || diagnostics.status === null || diagnostics.status < 200 || diagnostics.status >= 300) throw Error('Current upstream compiler advisory unavailable (HTTP ' + (diagnostics.status ?? 'unknown') + '); cannot recognize backport.');
  let text;
  try { text = await response.text(); }
  catch { throw Error('Current upstream compiler advisory response could not be read; cannot recognize backport.'); }
  if (authenticated && text.includes(token)) throw Error('Current upstream compiler advisory response rejected; cannot recognize backport.');
  let advisory;
  try { advisory = JSON.parse(text); }
  catch { throw Error('Current upstream compiler advisory is not valid JSON; cannot recognize backport.'); }
  if (!advisory || advisory.ghsa_id !== COMPILER_ADVISORY_ID) throw Error('Current upstream compiler advisory identity differs; cannot recognize backport.');
  return advisory;
}
