export interface ToolResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  message?: string;
}
