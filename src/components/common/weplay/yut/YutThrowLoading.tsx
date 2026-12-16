import "./yut-throw-loading.css";

/**
 * Stands in a character's place until its art is decided: four yut are thrown,
 * land, and are gathered up again. Both faces of a stick come from the entry
 * scene's own sticks. Only transform and opacity move, so the throw stays
 * smooth while the avatar is being drawn.
 */
export default function YutThrowLoading() {
  return (
    <span className="yut-sprite yut-throw-loading" aria-hidden="true">
      <span className="yut-throw-loading__scene">
        <i className="yut-throw-loading__shadow" />
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="yut-throw-loading__stick">
            <i />
            <i />
          </span>
        ))}
      </span>
    </span>
  );
}
