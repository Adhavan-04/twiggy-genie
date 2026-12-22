/** A rule was broken. `code` is stable for programs; `message` is safe to show the user. */
export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}
