import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export class ClinicWebsiteInputError extends BadRequestException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_INPUT_INVALID',
      message: 'Website content or version is invalid',
    });
  }
}

export class ClinicWebsiteVersionConflictError extends ConflictException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_VERSION_CONFLICT',
      message: 'The website changed; reload it before saving',
    });
  }
}

export class ClinicWebsiteSlugConflictError extends ConflictException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_SLUG_CONFLICT',
      message: 'This test path is already in use',
    });
  }
}

export class ClinicWebsiteVersionNotFoundError extends NotFoundException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_VERSION_NOT_FOUND',
      message: 'The requested website version is unavailable',
    });
  }
}

export class ClinicWebsiteNotPublishedError extends NotFoundException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_NOT_PUBLISHED',
      message: 'The clinic website is not available',
    });
  }
}

export class ClinicWebsiteBookingUnavailableError extends NotFoundException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_BOOKING_UNAVAILABLE',
      message: 'Appointment requests are unavailable for this clinic website',
    });
  }
}

export class ClinicWebsiteBookingRequestNotFoundError extends NotFoundException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_BOOKING_REQUEST_NOT_FOUND',
      message: 'The appointment request is unavailable',
    });
  }
}

export class ClinicWebsiteBookingRequestConflictError extends ConflictException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_BOOKING_REQUEST_CONFLICT',
      message: 'The appointment request has already changed',
    });
  }
}

export class ClinicWebsiteAvailabilityUnavailableError extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_AVAILABILITY_UNAVAILABLE',
      message: 'Online appointment availability is not configured for this clinic',
    });
  }
}

export class ClinicWebsiteRequestedSlotUnavailableError extends ConflictException {
  constructor() {
    super({
      code: 'CLINIC_WEBSITE_SLOT_UNAVAILABLE',
      message: 'The requested time is no longer available; select another time',
    });
  }
}
