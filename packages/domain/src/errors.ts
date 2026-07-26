export class DomainValidationError extends Error {
  override readonly name = "DomainValidationError";
}

export class DomainNotFoundError extends Error {
  override readonly name = "DomainNotFoundError";
}

export class DomainConflictError extends Error {
  override readonly name = "DomainConflictError";
}

export class DomainForbiddenError extends Error {
  override readonly name = "DomainForbiddenError";
}
