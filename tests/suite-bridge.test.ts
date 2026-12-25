import { describe, expect, it } from 'vitest';
import {
  buildWikiOpsReportUrl,
  decodeIncomingSnippetHash,
  SUITE_APPS,
  SUITE_SERVICES,
} from '../frontend/src/suite-bridge';

describe('888CloudSSH suite-bridge', () => {
  it('decodes #888snippet payload sent from 888wiki', () => {
    const payload = {
      source: '888wiki',
      name: 'Restart Nginx',
      command: 'sudo systemctl reload nginx',
      description: 'From Runbook',
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const decoded = decodeIncomingSnippetHash(`#888snippet=${encoded}`);
    expect(decoded).toEqual(payload);
  });

  it('rejects malformed or unrelated hashes', () => {
    expect(decodeIncomingSnippetHash('#other=1')).toBeNull();
    expect(decodeIncomingSnippetHash('#888snippet=invalid!!')).toBeNull();
  });

  it('builds a valid 888wiki ops report handoff URL', () => {
    const url = buildWikiOpsReportUrl({
      host: 'prod-tw-01',
      output: 'nginx: configuration file ok',
    });
    expect(url.startsWith('https://wiki.david888.com/#888handoff=')).toBe(true);
    const encoded = url.split('#888handoff=')[1];
    const json = JSON.parse(
      Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    );
    expect(json.source).toBe('888CloudSSH');
    expect(json.title).toContain('prod-tw-01');
    expect(json.content).toContain('nginx: configuration file ok');
    expect(json.tags).toEqual(['ops', 'ssh']);
    expect(SUITE_APPS).toHaveLength(7);
    expect(SUITE_SERVICES).toHaveLength(11);
  });

  it('uses a longer code fence when terminal output contains triple backticks', () => {
    const url = buildWikiOpsReportUrl({
      host: 'prod-tw-02',
      output: 'before\n```bash\necho hi\n```\nafter',
    });
    const encoded = url.split('#888handoff=')[1];
    const json = JSON.parse(
      Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    );
    expect(json.content).toContain('````text\nbefore\n```bash\necho hi\n```\nafter\n````');
  });
});
