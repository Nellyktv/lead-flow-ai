import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter } from 'react-router';
import { createPanelQueryClient } from './api/panel-query-client';
import { AppRouter } from './routes/AppRouter';

export const App = () => {
  const [queryClient] = useState(createPanelQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRouter />
      </BrowserRouter>
    </QueryClientProvider>
  );
};
