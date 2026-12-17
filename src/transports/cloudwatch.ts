import CloudWatchTransport from 'winston-cloudwatch';

export type CloudWatchTransportOptions = CloudWatchTransport.CloudwatchTransportOptions;

/**
 * Creates a CloudWatch transport for `LoggerOptions.transports`.
 *
 * Usage:
 *   createLogger('service', {
 *     transports: [createCloudWatchTransport({
 *       logGroupName: 'my-group',
 *       logStreamName: 'my-stream',
 *       awsRegion: 'eu-west-1',
 *     })],
 *   });
 *
 * `jsonMessage` defaults to true so structured log fields reach
 * CloudWatch as JSON instead of preformatted text.
 */
export function createCloudWatchTransport(
  options: CloudWatchTransportOptions,
): CloudWatchTransport {
  return new CloudWatchTransport({ jsonMessage: true, ...options });
}
