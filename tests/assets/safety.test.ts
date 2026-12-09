import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetError, safeJoin, sha256 } from '../../foundation/tools/assets/core.ts';
import {
  downloadPlan,
  type DownloadPlan,
  type HttpPort,
  type HttpResponse,
} from '../../foundation/tools/assets/fetch.ts';
import { tempWorkspace } from './support.ts';

const glb = (): Uint8Array => new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 0, 0, 0, 0]);

class FakeHttp implements HttpPort {
  readonly calls: string[] = [];
  private readonly handler: (url: string, call: number) => HttpResponse;

  constructor(handler: (url: string, call: number) => HttpResponse) {
    this.handler = handler;
  }

  async get(url: string): Promise<HttpResponse> {
    this.calls.push(url);
    return this.handler(url, this.calls.length);
  }
}

function plan(files: { path: string; url: string; expectedBytes: number | null; expectedMd5?: string | null }[]): DownloadPlan {
  return {
    provider: 'fixture',
    pageUrl: 'https://example.invalid/source',
    downloadUrl: 'https://example.invalid/download',
    author: 'Test',
    licenseId: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
    attribution: 'Test',
    files: files.map((file) => ({ ...file, expectedMd5: file.expectedMd5 ?? null })),
  };
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AssetError);
  expect((caught as AssetError).code).toBe(code);
}

describe('safeJoin', () => {
  const root = path.join('C:', 'fixture-root');

  it('accepts nested relative paths', () => {
    expect(safeJoin(root, 'textures/a.jpg')).toBe(path.resolve(root, 'textures/a.jpg'));
  });

  it('rejects traversal, absolutes, drives, NUL and the root itself', () => {
    for (const candidate of ['../escape', 'a/../../escape', '..\\escape', '/etc/passwd', 'C:/escape', 'C:\\escape', 'a\0b', '.']) {
      expect(() => safeJoin(root, candidate)).toThrow(AssetError);
    }
  });
});

describe('downloadPlan', () => {
  it('writes a verified file and records its hash', async () => {
    const workspace = tempWorkspace();
    try {
      const bytes = glb();
      const http = new FakeHttp(() => ({ status: 200, contentType: 'model/gltf-binary', bytes }));
      const records = await downloadPlan(
        plan([{ path: 'fixture.glb', url: 'https://example.invalid/fixture.glb', expectedBytes: bytes.byteLength }]),
        { http, sourceRoot: workspace.sourceRoot, budgetRemainingBytes: 1024 },
      );
      expect(records).toHaveLength(1);
      expect(records[0]?.sha256).toBe(sha256(bytes));
      expect(fs.readFileSync(path.join(workspace.sourceRoot, 'fixture.glb'))).toEqual(Buffer.from(bytes));
    } finally {
      workspace.cleanup();
    }
  });

  it('retries bounded 5xx failures and succeeds', async () => {
    const workspace = tempWorkspace();
    try {
      const bytes = glb();
      const http = new FakeHttp((_url, call) =>
        call < 3
          ? { status: 503, contentType: 'text/plain', bytes: new Uint8Array() }
          : { status: 200, contentType: 'model/gltf-binary', bytes },
      );
      const records = await downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: null }]), {
        http,
        sourceRoot: workspace.sourceRoot,
        budgetRemainingBytes: 1024,
        retries: 3,
        retryDelayMs: 0,
      });
      expect(records).toHaveLength(1);
      expect(http.calls).toHaveLength(3);
    } finally {
      workspace.cleanup();
    }
  });

  it('stops after the retry bound', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({ status: 500, contentType: 'text/plain', bytes: new Uint8Array() }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: null }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
          retries: 3,
          retryDelayMs: 0,
        }),
        'HTTP_STATUS',
      );
      expect(http.calls).toHaveLength(3);
    } finally {
      workspace.cleanup();
    }
  });

  it('does not retry a 404', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({ status: 404, contentType: 'text/plain', bytes: new Uint8Array() }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: null }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
          retries: 3,
          retryDelayMs: 0,
        }),
        'HTTP_STATUS',
      );
      expect(http.calls).toHaveLength(1);
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects a size mismatch', async () => {
    const workspace = tempWorkspace();
    try {
      const bytes = glb();
      const http = new FakeHttp(() => ({ status: 200, contentType: 'model/gltf-binary', bytes }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: 999 }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
        }),
        'SIZE_MISMATCH',
      );
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects a published checksum mismatch', async () => {
    const workspace = tempWorkspace();
    try {
      const bytes = glb();
      const http = new FakeHttp(() => ({ status: 200, contentType: 'model/gltf-binary', bytes }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: null, expectedMd5: 'deadbeef' }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
        }),
        'CHECKSUM_MISMATCH',
      );
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects bytes that do not match the extension', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({
        status: 200,
        contentType: 'model/gltf-binary',
        bytes: new TextEncoder().encode('not a glb at all'),
      }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.glb', url: 'https://example.invalid/f', expectedBytes: null }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
        }),
        'MAGIC_MISMATCH',
      );
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects a file above the per-file limit', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({ status: 200, contentType: 'application/octet-stream', bytes: new Uint8Array([1, 2, 3]) }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.bin', url: 'https://example.invalid/f', expectedBytes: null }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
          maxFileBytes: 2,
        }),
        'FILE_TOO_LARGE',
      );
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects a plan above the remaining budget before downloading', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({ status: 200, contentType: 'application/octet-stream', bytes: new Uint8Array([1]) }));
      await expectCode(
        downloadPlan(plan([{ path: 'fixture.bin', url: 'https://example.invalid/f', expectedBytes: 10 }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 5,
        }),
        'BUDGET_EXCEEDED',
      );
      expect(http.calls).toHaveLength(0);
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects a relative path that escapes the quarantine root', async () => {
    const workspace = tempWorkspace();
    try {
      const http = new FakeHttp(() => ({ status: 200, contentType: 'model/gltf-binary', bytes: glb() }));
      await expectCode(
        downloadPlan(plan([{ path: '../evil.glb', url: 'https://example.invalid/f', expectedBytes: null }]), {
          http,
          sourceRoot: workspace.sourceRoot,
          budgetRemainingBytes: 1024,
        }),
        'PATH_UNSAFE',
      );
      expect(fs.existsSync(path.join(workspace.root, 'evil.glb'))).toBe(false);
    } finally {
      workspace.cleanup();
    }
  });
});
