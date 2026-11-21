import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export class ClinicalWorkInputValidationError extends BadRequestException {
  constructor() {
    super({
      code: 'CLINICAL_WORK_INPUT_INVALID',
      message: 'Clinical work input is invalid',
    });
  }
}

export class ClinicalWorkNotFoundError extends NotFoundException {
  constructor() {
    super({
      code: 'CLINICAL_WORK_NOT_FOUND',
      message: 'Clinical work record was not found',
    });
  }
}

export class ClinicalWorkStateConflictError extends ConflictException {
  constructor() {
    super({
      code: 'CLINICAL_WORK_STATE_CONFLICT',
      message: 'Clinical work record changed or does not allow this action',
    });
  }
}

export class ClinicalWorkScopeForbiddenError extends ForbiddenException {
  constructor() {
    super({
      code: 'CLINICAL_WORK_SCOPE_FORBIDDEN',
      message: 'Clinical work record is outside the assigned facility or branch scope',
    });
  }
}
