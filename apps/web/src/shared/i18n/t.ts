import ru from './ru.json';

export type TextKey = keyof typeof ru;

export const t = (key: TextKey): string => ru[key];
