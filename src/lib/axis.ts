import type { CollectionEntry } from 'astro:content';
import type { MarkdownHeading } from 'astro';
import type { Dictionary } from '../i18n/en';
import { entryKey } from './content';

/**
 * "On this page" items for the axis gutter, one builder per view.
 *
 * Every tick points at an element id on the same page. The ids that come from
 * content (one per project card, one per role) are built here and nowhere
 * else: the sections call the same helpers to stamp the ids, so a tick can
 * never point at an anchor that the markup spells differently.
 *
 * Labels are either dictionary strings or content that is already localised
 * (project titles, role titles, case-study headings), so nothing here is
 * hardcoded interface text.
 */

export interface AxisEntry {
  /** Id of the element the tick scrolls to and tracks. */
  target: string;
  label: string;
}

export function projectAnchor(project: CollectionEntry<'projects'>): string {
  return `project-${entryKey(project)}`;
}

export function roleAnchor(role: CollectionEntry<'roles'>): string {
  return `role-${entryKey(role)}`;
}

/** "Senior Consultant — Data Engineer" → "Senior Consultant". The gutter is
 *  9rem wide; the part after the dash repeats on every role. */
function shortRole(role: CollectionEntry<'roles'>): string {
  return role.data.role.split(/\s+[—–-]\s+/)[0] ?? role.data.role;
}

export function homeAxis(t: Dictionary): AxisEntry[] {
  return [
    { target: 'about', label: t.nav.about },
    { target: 'projects', label: t.nav.projects },
    { target: 'experience', label: t.nav.experience },
    { target: 'skills', label: t.nav.skills },
    { target: 'certifications', label: t.nav.credentials },
    { target: 'contact', label: t.nav.contact },
  ];
}

export function projectsAxis(projects: CollectionEntry<'projects'>[], t: Dictionary): AxisEntry[] {
  return [
    ...projects.map((project) => ({ target: projectAnchor(project), label: project.data.title })),
    { target: 'contact', label: t.nav.contact },
  ];
}

/** Overview, then the case study's own h2s (ids come from Astro's heading
 *  slugs), then Contact. */
export function caseStudyAxis(headings: MarkdownHeading[], t: Dictionary): AxisEntry[] {
  return [
    { target: 'overview', label: t.projects.overview },
    ...headings
      .filter((heading) => heading.depth === 2)
      .map((heading) => ({ target: heading.slug, label: heading.text })),
    { target: 'contact', label: t.nav.contact },
  ];
}

export function experienceAxis(
  roles: CollectionEntry<'roles'>[],
  hasEducation: boolean,
  t: Dictionary,
): AxisEntry[] {
  return [
    ...roles.map((role) => ({ target: roleAnchor(role), label: shortRole(role) })),
    ...(hasEducation ? [{ target: 'education', label: t.experience.education }] : []),
    { target: 'contact', label: t.nav.contact },
  ];
}

export function skillsAxis(t: Dictionary): AxisEntry[] {
  return [
    { target: 'skills', label: t.skills.label },
    { target: 'certifications', label: t.certifications.title },
    { target: 'contact', label: t.nav.contact },
  ];
}

export function cvAxis(t: Dictionary): AxisEntry[] {
  return [
    { target: 'cv-profile', label: t.pages.cv.profile },
    { target: 'cv-experience', label: t.pages.cv.experience },
    { target: 'cv-skills', label: t.pages.cv.skills },
    { target: 'cv-certifications', label: t.pages.cv.certifications },
    { target: 'cv-education', label: t.pages.cv.education },
    { target: 'contact', label: t.nav.contact },
  ];
}
