import axios, { isAxiosError } from 'axios';

const REQUEST_TIMEOUT_MS = 15_000;

export const api = axios.create({
  baseURL: '/api',
  timeout: REQUEST_TIMEOUT_MS,
  withCredentials: true,
});

export const getApiStatus = (error: unknown) =>
  isAxiosError(error) ? error.response?.status : undefined;
