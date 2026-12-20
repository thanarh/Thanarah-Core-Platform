import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

export class TreatmentPlanInputError extends BadRequestException {
  constructor() {
    super({ code: 'TREATMENT_PLAN_INPUT_INVALID', message: 'Treatment plan input is invalid' });
  }
}

export class TreatmentPlanNotFoundError extends NotFoundException {
  constructor() {
    super({ code: 'TREATMENT_PLAN_NOT_FOUND', message: 'Treatment plan was not found' });
  }
}

export class TreatmentPlanConflictError extends ConflictException {
  constructor() {
    super({
      code: 'TREATMENT_PLAN_STATE_CONFLICT',
      message: 'Treatment plan changed or does not allow this action',
    });
  }
}

export class TreatmentPlanScopeError extends ForbiddenException {
  constructor() {
    super({
      code: 'TREATMENT_PLAN_SCOPE_FORBIDDEN',
      message: 'Treatment plan is outside the authenticated staff scope',
    });
  }
}

export class TreatmentPlanReferenceError extends UnprocessableEntityException {
  constructor() {
    super({
      code: 'TREATMENT_PLAN_REFERENCE_INVALID',
      message: 'A linked patient, encounter, service, or invoice is unavailable or ineligible',
    });
  }
}
