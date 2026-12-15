import GenerateVideo from '@/components/story-animation/GenerateVideo';

export default function Layout({ children }) {
  return <>
    <GenerateVideo engine="motion" fixed />
    {children}
  </>;
}
