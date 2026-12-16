// NodeNext imports use the emitted .js name, even when dev runs the .ts source.
export const resolve = async (specifier, context, nextResolve) => {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (
      error.code !== 'ERR_MODULE_NOT_FOUND' ||
      !specifier.startsWith('.') ||
      !specifier.endsWith('.js') ||
      !context.parentURL?.endsWith('.ts')
    )
      throw error;
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
};
