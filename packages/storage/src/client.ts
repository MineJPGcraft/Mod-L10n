import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "@mod-l10n/shared";

export interface StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  presignUploadTtlSeconds: number;
  presignDownloadTtlSeconds: number;
}

export class R2StorageClient {
  private readonly client: S3Client;
  readonly bucket: string;
  private readonly presignUploadTtlSeconds: number;
  private readonly presignDownloadTtlSeconds: number;

  constructor(config: StorageConfig) {
    this.bucket = config.bucket;
    this.presignUploadTtlSeconds = config.presignUploadTtlSeconds;
    this.presignDownloadTtlSeconds = config.presignDownloadTtlSeconds;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.endpoint.includes("localhost") || config.endpoint.includes("127.0.0.1"),
      // Critical for Cloudflare R2 & browser presigned PUT compatibility (AWS SDK >= 3.729)
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async createPresignedUploadUrl(params: {
    key: string;
    contentType?: string;
    contentLength?: number;
    expiresIn?: number;
  }): Promise<{ url: string; expiresInSeconds: number }> {
    const expiresInSeconds = params.expiresIn ?? this.presignUploadTtlSeconds;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType ?? "application/java-archive",
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { url, expiresInSeconds };
  }

  async createPresignedDownloadUrl(params: {
    key: string;
    downloadFileName?: string;
    expiresIn?: number;
  }): Promise<{ url: string; expiresInSeconds: number }> {
    const expiresInSeconds = params.expiresIn ?? this.presignDownloadTtlSeconds;
    const contentDisposition = params.downloadFileName
      ? `attachment; filename*=UTF-8''${encodeURIComponent(params.downloadFileName)}`
      : undefined;
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ...(contentDisposition ? { ResponseContentDisposition: contentDisposition } : {}),
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { url, expiresInSeconds };
  }

  async objectExists(key: string): Promise<{ exists: boolean; contentLength?: number }> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { exists: true, contentLength: head.ContentLength };
    } catch (err) {
      const statusCode = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata
        ?.httpStatusCode;
      if (statusCode === 404) {
        return { exists: false };
      }
      throw err;
    }
  }

  async putObject(params: {
    key: string;
    body: Uint8Array | string;
    contentType: string;
  }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
  }

  async getObjectBytes(key: string): Promise<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!response.Body) {
      throw new Error(`R2 对象为空: ${key}`);
    }
    return await response.Body.transformToByteArray();
  }

  async getObjectText(key: string): Promise<string> {
    const bytes = await this.getObjectBytes(key);
    return new TextDecoder("utf-8").decode(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async deletePrefixOlderThan(prefix: string, olderThan: Date): Promise<number> {
    let deleted = 0;
    let continuationToken: string | undefined;

    do {
      const list = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      const expiredKeys = (list.Contents ?? [])
        .filter((obj) => obj.Key && obj.LastModified && obj.LastModified < olderThan)
        .map((obj) => ({ Key: obj.Key! }));

      if (expiredKeys.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: expiredKeys, Quiet: true },
          }),
        );
        deleted += expiredKeys.length;
      }

      continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (continuationToken);

    return deleted;
  }
}

let singletonStorage: R2StorageClient | null = null;

export function getR2Storage(): R2StorageClient {
  if (!singletonStorage) {
    const env = getEnv();
    singletonStorage = new R2StorageClient({
      endpoint: env.R2_ENDPOINT,
      region: env.R2_REGION,
      bucket: env.R2_BUCKET,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      presignUploadTtlSeconds: env.R2_PRESIGN_UPLOAD_TTL,
      presignDownloadTtlSeconds: env.R2_PRESIGN_DOWNLOAD_TTL,
    });
  }
  return singletonStorage;
}
