import { panelSessionSchema } from 'shared/panel';
import { api } from './client.api';

export const getSession = async () => {
  const { data } = await api.get('/auth/session');
  return panelSessionSchema.parse(data);
};

export const login = async (password: string) => {
  const { data } = await api.post('/auth/login', { password });
  return panelSessionSchema.parse(data);
};

export const loginDemo = async () => {
  const { data } = await api.post('/auth/demo');
  return panelSessionSchema.parse(data);
};

export const loginTrial = async () => {
  const { data } = await api.post('/auth/trial');
  return panelSessionSchema.parse(data);
};

export const logout = async () => {
  await api.post('/auth/logout');
};
