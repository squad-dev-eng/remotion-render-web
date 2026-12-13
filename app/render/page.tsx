import type { Metadata } from 'next';
import { RenderApp } from '@/components/render/RenderApp';

export const metadata: Metadata = {
  title: 'Renderer',
  description: 'Upload a Remotion project ZIP and render an MP4 on the server.',
};

export default function RenderPage(): JSX.Element {
  return <RenderApp />;
}
