import { useEffect, useState } from 'react';
import { imageUrl } from './storage';

export function useImageUrl(id: string | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    setUrl(undefined);
    if (id) imageUrl(id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id]);
  return url;
}
