import business from '../../../../../config/business.json';

const SERVICE_TITLES = new Map(
  business.services.map(({ key, title }) => [key, title]),
);

export const BUSINESS_NAME = business.name;

export const getServiceTitle = (service: string) =>
  SERVICE_TITLES.get(service) ?? service;

export const BUSINESS_TIME_ZONE = business.workingHours.timezone;
