import { ChildProcess, spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnAndCapture } from '../src/services/spawn-and-capture';

vi.mock('child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('child_process')>(),
  spawn: vi.fn(),
}));

function fakeChild() {
  const child = new ChildProcess();
  const stdout = new PassThrough();
  child.stdout = stdout;
  child.stderr = new PassThrough();
  vi.mocked(spawn).mockReturnValue(child);
  return { child, stdout };
}

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('spawnAndCapture', () => {
  it('captures error output that arrives after exit but before close', async () => {
    const { child, stdout } = fakeChild();
    const onFailedOutput = vi.fn();
    const result = spawnAndCapture('fake-agent', [], { env: {}, onFailedOutput });

    child.emit('exit', 1, null);
    stdout.write('API_KEY_INVALID\n');
    child.emit('close', 1, null);

    await expect(result).resolves.toBeNull();
    expect(onFailedOutput).toHaveBeenCalledExactlyOnceWith('API_KEY_INVALID');
  });

  it('collects final stdout on successful exit too', async () => {
    const { child, stdout } = fakeChild();
    const result = spawnAndCapture('fake-agent', [], { env: {} });

    stdout.write('first ');
    child.emit('exit', 0, null);
    stdout.write('last\n');
    child.emit('close', 0, null);

    await expect(result).resolves.toBe('first last');
  });

  it('does not report a second failure when close follows a spawn error', async () => {
    const { child, stdout } = fakeChild();
    const onFailedOutput = vi.fn();
    const result = spawnAndCapture('fake-agent', [], { env: {}, onFailedOutput });

    child.emit('error', new Error('spawn failed'));
    stdout.write('late output');
    child.emit('close', 1, null);

    await expect(result).resolves.toBeNull();
    expect(onFailedOutput).not.toHaveBeenCalled();
  });

  it('keeps the timeout bounded if exit occurs before the streams close', async () => {
    vi.useFakeTimers();
    const { child, stdout } = fakeChild();
    const kill = vi.spyOn(child, 'kill').mockReturnValue(true);
    const onFailedOutput = vi.fn();
    const result = spawnAndCapture('fake-agent', [], {
      env: {}, timeoutMs: 100, onFailedOutput,
    });

    child.emit('exit', 0, null);
    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toBeNull();
    expect(kill).not.toHaveBeenCalled();
    stdout.write('late output');
    child.emit('close', 1, null);
    expect(onFailedOutput).not.toHaveBeenCalled();
  });
});
