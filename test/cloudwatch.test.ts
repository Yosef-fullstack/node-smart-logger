import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCloudWatchTransport } from '../src/transports/cloudwatch.js';

const { constructor } = vi.hoisted(() => ({ constructor: vi.fn() }));

vi.mock('winston-cloudwatch', () => ({ default: constructor }));

beforeEach(() => {
  constructor.mockReset();
  constructor.mockImplementation(function (): object { return {}; });
});

describe('createCloudWatchTransport', () => {
  it('defaults to JSON and forwards transport options without contacting AWS', () => {
    createCloudWatchTransport({ logGroupName: 'group', logStreamName: 'stream', awsRegion: 'eu-west-1' });
    expect(constructor).toHaveBeenCalledWith({
      jsonMessage: true, logGroupName: 'group', logStreamName: 'stream', awsRegion: 'eu-west-1',
    });
  });

  it('preserves an explicit JSON override', () => {
    createCloudWatchTransport({ jsonMessage: false });
    expect(constructor).toHaveBeenCalledWith({ jsonMessage: false });
  });
});
