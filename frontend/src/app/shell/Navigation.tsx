import { useQuery } from '@tanstack/react-query';
import { courseKeys, listMyCourses } from '../../features/courses/courses.api';
import { useCapabilities } from '../capabilities';
import { PLATFORM_NAV, TENANT_NAV, visibleNav } from './nav';
import { Sidebar, type SidebarProps } from './Sidebar';

export type NavigationProps = Omit<SidebarProps, 'groups' | 'courses'> & {
  has: (permission: string) => boolean;
};

/**
 * The side menu with what it offers this person. A chunk of its own, loaded when it is SHOWN: at once beside the page on a
 * wide screen, on a phone when the menu is opened, so a phone neither downloads the navigation nor reads the courses
 * before the page it came for.
 */
export function Navigation({ has, ...sidebar }: NavigationProps) {
  // the caller's own courses (the same read as the home page): decides the teaching entry and lists them
  const mine = useQuery({
    queryKey: [...courseKeys.mine, 'home'],
    queryFn: ({ signal }) => listMyCourses(undefined, signal),
    enabled: !sidebar.platform,
    staleTime: 60_000,
    // this chunk arrives after the page: arriving must not re-ask for a list the page is just showing as failed
    retryOnMount: false,
  });
  const courses = mine.data?.items ?? [];
  const { teaches, learns } = useCapabilities();
  const groups = visibleNav(sidebar.platform ? PLATFORM_NAV : TENANT_NAV, has, { teaches, learns });
  // only a person who takes part in a course gets a list of them in the menu (an administrator who only administers has none)
  return <Sidebar {...sidebar} groups={groups} courses={learns || teaches ? courses : []} />;
}
