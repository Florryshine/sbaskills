import StickFigureStudio from '@/components/story-animation/StickFigureStudio';
import StoryAnimationEngineWorkspace from '@/components/story-animation/EngineWorkspace';
import GenerateVideo from '@/components/story-animation/GenerateVideo';

export default function StickFigureStudioPage() {
  return <>
    <StickFigureStudio />
    <GenerateVideo engine="stick" fixed />
    <StoryAnimationEngineWorkspace initialEngine="stick" />
  </>;
}
