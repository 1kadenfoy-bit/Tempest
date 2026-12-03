// Fetch JSON, trying up to four times with a growing pause (the BC map
// services drop long requests now and then).
export async function getJson(url, timeoutMs) {
  for (let n = 1; n <= 4; n++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return await r.json();
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (n === 4) throw e;
      console.error(`retrying (${n}): ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000 * n));
    }
  }
}
