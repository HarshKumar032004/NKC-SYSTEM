'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { useQueryClient } from '@tanstack/react-query';

function MFAVerificationForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mfaChallengeToken = searchParams.get('challenge');
  const queryClient = useQueryClient();

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const inputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);

  // Safeguard: Pause global background fetching while in this intermediate state.
  useEffect(() => {
    queryClient.cancelQueries();
    // We can't perfectly pause queries globally without changing QueryClient config, 
    // but typically no protected queries run on /login/mfa anyway.
    
    // Focus the input automatically
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, [queryClient]);

  // Auto-submit logic
  useEffect(() => {
    if (token.length === 6 && !loading && !isSubmittingRef.current) {
      handleVerify(new Event('submit') as unknown as React.FormEvent);
    }
  }, [token, loading]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }
    if (token.length < 6) {
      setError('Please enter the 6-digit code.');
      return;
    }

    if (!mfaChallengeToken) {
      setError('Invalid session. Please log in again.');
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    
    try {
      setError('');
      // Send code + single-use challenge token to backend, which sets HttpOnly cookies directly
      const response = await apiClient.post('/auth/mfa/verify', { mfaChallengeToken, token });
      
      // Backend sets HttpOnly cookies. Hydrate non-secret user profile in Zustand.
      if (response.data?.user) {
        useAuthStore.getState().setAuth(response.data.user);
      }
      
      // Clear auth-related state to let user session refresh
      queryClient.clear();
      
      // Redirect home (keep submission locked until navigation finishes)
      router.push('/');
      router.refresh();
    } catch (err: unknown) {
      console.error('MFA Verification failed', err);
      setError((err as any).response?.data?.message || 'Invalid code. Please try again.');
      setToken('');
      isSubmittingRef.current = false;
      setLoading(false);
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }
  };

  const goBack = () => {
    router.push('/login');
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2 text-center">
          <div className="flex justify-center mb-2">
            <div className="rounded-full bg-primary/10 p-3">
              <ShieldCheck className="h-6 w-6 text-primary" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">Two-Factor Authentication</CardTitle>
          <CardDescription>
            Enter the 6-digit code from your authenticator app
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleVerify}>
          <CardContent className="space-y-4">
            {error && (
              <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-950/50 rounded-md border border-red-200 dark:border-red-900">
                {error}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="token" className="sr-only">Authentication Code</Label>
              <Input 
                id="token" 
                ref={inputRef}
                type="text" 
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000" 
                className="text-center text-3xl tracking-[0.5em] font-mono h-16"
                value={token}
                onChange={(e) => setToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={loading}
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-4">
            <Button type="submit" className="w-full" isLoading={loading}>
              Verify
            </Button>
            <Button variant="ghost" type="button" className="w-full text-muted-foreground" onClick={goBack} disabled={loading}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Login
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

export default function MFAPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center">Loading...</div>}>
      <MFAVerificationForm />
    </Suspense>
  );
}
