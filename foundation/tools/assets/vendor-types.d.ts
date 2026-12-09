declare module 'gltf-validator' {
  export interface GltfValidationMessage {
    code: string;
    severity: number;
    message: string;
    pointer?: string;
  }

  export interface GltfValidationReport {
    uri: string;
    mimeType: string;
    validatorVersion: string;
    issues: {
      numErrors: number;
      numWarnings: number;
      numInfos: number;
      numHints: number;
      messages: GltfValidationMessage[];
      truncated: boolean;
    };
    info: {
      version?: string;
      generator?: string;
      extensionsUsed?: string[];
      extensionsRequired?: string[];
      resources?: { pointer: string; mimeType: string; storage: string; uri?: string; byteLength: number }[];
      animationCount?: number;
      materialCount?: number;
      hasMorphTargets?: boolean;
      hasSkins?: boolean;
      hasTextures?: boolean;
      drawCallCount?: number;
      totalVertexCount?: number;
      totalTriangleCount?: number;
    };
  }

  export function validateBytes(
    data: Uint8Array,
    options?: { uri?: string; maxIssues?: number; ignoredIssues?: string[]; severityOverrides?: Record<string, number> },
  ): Promise<GltfValidationReport>;

  export function validateString(
    json: string,
    options?: { uri?: string; maxIssues?: number; ignoredIssues?: string[]; severityOverrides?: Record<string, number> },
  ): Promise<GltfValidationReport>;

  export function version(): string;
}
