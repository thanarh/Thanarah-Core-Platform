import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export class ClinicInventoryInputError extends BadRequestException {
  constructor() {
    super({ code: 'CLINIC_INVENTORY_INPUT_INVALID', message: 'Inventory input is invalid' });
  }
}

export class ClinicInventoryNotFoundError extends NotFoundException {
  constructor() {
    super({ code: 'CLINIC_INVENTORY_NOT_FOUND', message: 'Inventory record was not found' });
  }
}

export class ClinicInventoryConflictError extends ConflictException {
  constructor(code = 'CLINIC_INVENTORY_STATE_CONFLICT') {
    super({ code, message: 'Inventory state changed or the requested transition is invalid' });
  }
}

export class ClinicInventoryScopeForbiddenError extends ForbiddenException {
  constructor() {
    super({
      code: 'CLINIC_INVENTORY_SCOPE_FORBIDDEN',
      message: 'The requested location is outside your scope',
    });
  }
}
