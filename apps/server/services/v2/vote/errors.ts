export class VoteServiceError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "VoteServiceError";
    this.status = status;
  }
}
