import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ClockIcon, PencilIcon, TrashIcon } from '@heroicons/react/24/outline';
import type React from 'react';
import { useState } from 'react';
import { DoneCheckbox } from '@/components/Cards/DoneCheckbox';
import { ImageViewerModal } from '@/components/Layout/ImageViewerModal';
import { LocationWarning } from '@/components/Layout/LocationWarning';
import { TodoChip } from '@/components/Todos/TodoChip';
import type { ActivityTodo } from '@/components/Todos/todoSelectors';
import type { Accommodation, Activity } from '@/types';
import { ActivityType } from '@/types/trip';
import { getActivityTypeIcon } from '@/utils/activityUtils';
import { formatMinutes, generateGoogleMapsPlaceUrl, generateGoogleMapsUrl } from '@/utils/tripUtils';
import { activityHasLocationIssues } from '@/utils/validationUtils';

interface ActivityCardProps {
  accommodation?: Accommodation;
  activity: Activity;
  isDone: boolean;
  isDraggable?: boolean;
  isSelected: boolean;
  // The most urgent open todo linked to this activity, if any.
  linkedTodo?: ActivityTodo;
  onDelete?: (activity: Activity) => void;
  onEdit?: (activity: Activity) => void;
  onLogVisit?: () => void;
  onSelect: (activityId: string) => void;
  onToggleDone: (activityId: string, done: boolean) => void;
}

export const ActivityCard: React.FC<ActivityCardProps> = ({
  activity,
  accommodation,
  isSelected,
  isDone,
  linkedTodo,
  onToggleDone,
  onSelect,
  onEdit,
  onDelete,
  onLogVisit,
  isDraggable = false,
}) => {
  const [isImageViewerOpen, setIsImageViewerOpen] = useState(false);
  const showLocationWarning = activityHasLocationIssues(activity);

  // Only use sortable if draggable is enabled
  const sortable = useSortable({
    id: activity.activity_id,
    disabled: !isDraggable,
  });

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = sortable;

  const style = isDraggable
    ? {
        transform: CSS.Transform.toString(transform),
        transition,
      }
    : {};

  const handleNavigate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = generateGoogleMapsUrl(activity, accommodation?.location ? { location: accommodation.location } : undefined);
    window.open(url, '_blank');
  };

  return (
    <>
      <div
        className={`
          ${isDraggable && isDragging ? 'z-50 scale-105 opacity-50' : ''}
          ${isDraggable ? 'touch-none' : ''} w-full transition-transform duration-200`}
        ref={isDraggable ? setNodeRef : undefined}
        style={style}
      >
        <div
          aria-label={`${activity.activity_name}${isDone ? ', done' : ''}${isSelected ? ', selected' : ''}`}
          // Done cards live only in the Journal, where a visit is a memory rather than a crossed-off task:
          // the rail node, the ticked box and the visit time say done, so the card stays solid and legible.
          className={`relative min-h-[60px] w-full cursor-pointer touch-manipulation rounded-lg p-3 shadow-md transition-all duration-200 hover:shadow-lg active:bg-orange-500/10 ${
            isSelected ? 'bg-sky-500/10 ring-2 ring-sky-500 ring-offset-2' : 'bg-white'
          }`}
          data-activity-id={activity.activity_id}
          onClick={() => onSelect(activity.activity_id)}
          onKeyDown={(e) => {
            // Keys bubbling up from the checkbox or a button belong to that control;
            // swallowing them here would turn a Space tick into a card select.
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(activity.activity_id);
            }
          }}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: composite widget — card contains buttons/links, can't use role="button"
          tabIndex={0}
        >
          {/* Drag Handle - positioned inside the card on the left edge middle */}
          {isDraggable && (
            <button
              {...attributes}
              {...listeners}
              aria-label="Drag to reorder activity"
              aria-roledescription="sortable"
              className="absolute top-1/2 left-2 z-10 flex min-h-[32px] min-w-[32px] -translate-y-1/2 transform cursor-grab touch-none items-center justify-center rounded-md border-none bg-transparent p-1 transition-all duration-200 hover:bg-sky-500/20 active:cursor-grabbing active:bg-sky-500/30"
              onClick={(e) => e.stopPropagation()}
              type="button"
            >
              {/* Drag handle icon */}
              <svg
                className="h-4 w-4 text-gray-400 hover:text-sky-500"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <path d="M8 9h8m-8 6h8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}

          {/* Card content with left padding when draggable */}
          <div className={isDraggable ? 'pl-8' : ''}>
            {/* Header with checkbox and title */}
            <div className="mb-2 flex items-start space-x-3">
              <div className="shrink-0 pt-0.5">
                <DoneCheckbox
                  accent="emerald"
                  ariaLabel={`Mark "${activity.activity_name}" done`}
                  checked={isDone}
                  onToggle={(done) => onToggleDone(activity.activity_id, done)}
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h4 className="font-semibold text-base text-gray-900">
                      <span className="mr-2">{getActivityTypeIcon(activity.activity_type ?? ActivityType.OTHER)}</span>
                      {activity.activity_name}
                    </h4>
                    {isDone && (activity.visited_at || activity.visit_duration_minutes) && (
                      <p className="mt-0.5 text-emerald-700 text-xs">
                        {activity.visited_at?.slice(11, 16)}
                        {activity.visited_at && activity.visit_duration_minutes ? ' · ' : ''}
                        {activity.visit_duration_minutes ? formatMinutes(activity.visit_duration_minutes) : ''}
                      </p>
                    )}
                    {linkedTodo && (
                      <div className="mt-1">
                        <TodoChip lead="🎟" today={linkedTodo.today} todo={linkedTodo.todo} />
                      </div>
                    )}
                  </div>

                  {(onEdit || onDelete || onLogVisit) && (
                    <div className="ml-2 flex shrink-0 gap-1">
                      {onLogVisit && (
                        <button
                          aria-label="Log visit details"
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-emerald-500/10 hover:text-emerald-600"
                          onClick={(e) => {
                            e.stopPropagation();
                            onLogVisit();
                          }}
                          type="button"
                        >
                          <ClockIcon className="h-4 w-4" />
                        </button>
                      )}
                      {onEdit && (
                        <button
                          aria-label="Edit activity"
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-sky-500/10 hover:text-sky-600"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(activity);
                          }}
                          type="button"
                        >
                          <PencilIcon className="h-4 w-4" />
                        </button>
                      )}
                      {onDelete && (
                        <button
                          aria-label="Delete activity"
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-500/10 hover:text-red-600"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(activity);
                          }}
                          type="button"
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}

                  {activity.thumbnail_url && (
                    <div className="ml-3 shrink-0">
                      <img
                        alt={activity.activity_name}
                        className="h-16 w-16 cursor-pointer rounded-lg object-cover transition-transform hover:scale-105"
                        decoding="async"
                        height={64}
                        loading="lazy"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsImageViewerOpen(true);
                        }}
                        src={activity.thumbnail_url}
                        width={64}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Content section */}
            {activity.location?.address && <p className="mb-2 text-gray-600 text-sm">📍 {activity.location.address}</p>}

            {(activity.duration || activity.travel_time_from_accommodation) && (
              <div className="mb-2 grid grid-cols-2 gap-2 text-sm">
                {activity.duration && (
                  <div>
                    <span className="font-medium text-gray-500">Duration:</span>
                    <span className="ml-1 text-gray-900">{activity.duration}</span>
                  </div>
                )}
                {activity.travel_time_from_accommodation && (
                  <div>
                    <span className="font-medium text-gray-500">Travel time:</span>
                    <span className="ml-1 text-gray-900">{activity.travel_time_from_accommodation}</span>
                  </div>
                )}
              </div>
            )}

            {activity.remarks && <p className="mb-2 text-gray-700 text-sm italic">💡 {activity.remarks}</p>}

            {/* Location warning */}
            {showLocationWarning && (
              <div className="mb-2">
                <LocationWarning
                  message="This activity cannot be displayed on the map due to missing or invalid location data."
                  type="activity"
                />
              </div>
            )}

            {/* Action buttons */}
            <div className="flex gap-2 border-gray-100 border-t pt-2">
              {activity.url && (
                <a
                  className="flex min-h-[30px] flex-1 touch-manipulation items-center justify-center rounded-sm border border-sky-200 font-medium text-sky-700 text-sm transition-colors hover:border-sky-300 hover:text-sky-800 active:text-sky-900"
                  href={activity.url}
                  onClick={(e) => e.stopPropagation()}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  📋 Details
                </a>
              )}

              {activity.google_place_id && (
                <a
                  className="flex min-h-[30px] flex-1 touch-manipulation items-center justify-center rounded-sm border border-sky-200 font-medium text-sky-700 text-sm transition-colors hover:border-sky-300 hover:text-sky-800 active:text-sky-900"
                  href={generateGoogleMapsPlaceUrl(activity.google_place_id, activity.activity_name)}
                  onClick={(e) => e.stopPropagation()}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  📍 Maps
                </a>
              )}

              <button
                className="min-h-[30px] flex-1 touch-manipulation rounded-sm bg-sky-700 px-3 py-2 text-sm text-white transition-colors hover:bg-sky-800 active:bg-sky-900"
                onClick={handleNavigate}
                type="button"
              >
                🧭 Direction
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Image Viewer Modal */}
      {activity.thumbnail_url && (
        <ImageViewerModal
          altText={activity.activity_name}
          imageUrl={activity.thumbnail_url}
          isOpen={isImageViewerOpen}
          onClose={() => setIsImageViewerOpen(false)}
        />
      )}
    </>
  );
};
