export type RiskLevel = 'safe' | 'caution' | 'protected';

export interface PortProcess {
  port: number;
  pid: number;
  processName: string;
  protocol: 'tcp' | 'udp' | string;
  status: string;
  command?: string;
  address?: string;
  raw?: string;
  riskLevel?: RiskLevel;
  appType?: string;
}

export type SupportedPlatform = 'darwin' | 'linux' | 'win32';

export interface KillResult {
  pid: number;
  success: boolean;
  signal?: string;
  error?: string;
}
