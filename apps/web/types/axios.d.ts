import "axios";

declare module "axios" {
  export interface AxiosRequestConfig {
    /** 为 true 时跳过 api 响应拦截器里的统一错误处理 */
    noCatch?: boolean;
  }
}
