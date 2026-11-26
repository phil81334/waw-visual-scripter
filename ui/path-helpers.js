// These functions are emitted only for documents that use a rounded path.
export const createPath = String.raw`// 'lower' and 'upper' are the centres of the two turns. Their order sets
// the direction of travel along the upper run. Radius is in Radiant units.
_make_rounded_path(lower, upper, radius)
{
    if (distance(lower, upper) < 0.01)
    {
        println("Rounded path: place its two markers at different origins.");
        return;
    }

    path = spawnStruct();
    path.lower = lower;
    path.upper = upper;
    path.radius = radius;
    path.span = distance(lower, upper);

    // A unit vector describes a direction without changing a distance.
    path.forward = vectorNormalize(upper - lower);
    up = (0, 0, 1);
    alignment = vectorDot(path.forward, up);
    if (alignment > 0.9999 || alignment < -0.9999)
        up = (1, 0, 0);

    // Remove the part of 'up' that points along the slope. The remaining
    // direction separates the two runs at right angles to the slope.
    along = vectorDot(up, path.forward);
    path.normal = vectorNormalize(up - common_scripts\utility::vectorScale(path.forward, along));
    path.half_turn = 3.14159265 * radius;
    path.length = 2 * (path.span + path.half_turn);
    return path;
}`;

export const followPath = String.raw`// Find the nearest place on the loop to the entity's origin in Radiant.
// Returning distance around the route (rather than an array index) lets
// each mover keep its own starting place regardless of GetEntArray order.
_nearest_distance(path, origin)
{
    offset = origin - path.lower;
    forward = vectorDot(offset, path.forward);
    height = vectorDot(offset, path.normal);

    // Between the turn centres there are two straight runs.
    if (forward >= 0 && forward <= path.span)
    {
        if (height >= 0)
            return forward;
        return path.span + path.half_turn + (path.span - forward);
    }

    // Beyond either end the nearest point lies on a semicircle. Project
    // onto its radius, then convert the angle in degrees to travel distance.
    beyond = forward;
    radial_height = -height;
    start = 2 * path.span + path.half_turn;
    if (forward > path.span)
    {
        beyond = forward - path.span;
        radial_height = height;
        start = path.span;
    }

    radial_length = distance((0, 0, 0), (beyond, height, 0));
    cosine = radial_height / radial_length;
    // Floating-point rounding can put the ratio just outside acos's range.
    if (cosine > 1)
        cosine = 1;
    if (cosine < -1)
        cosine = -1;
    return start + path.half_turn * acos(cosine) / 180;
}

// Convert distance travelled into a world position. The four pieces join
// in order: upper run, far turn, return run, near turn.
_point_on_path(path, travel)
{
    // Subtract completed laps to wrap back to the beginning.
    travel -= int(travel / path.length) * path.length;
    if (travel < path.span)
    {
        forward = travel;
        height = path.radius;
    }
    else if (travel < path.span + path.half_turn)
    {
        angle = 180 * (travel - path.span) / path.half_turn;
        forward = path.span + path.radius * sin(angle);
        height = path.radius * cos(angle);
    }
    else if (travel < 2 * path.span + path.half_turn)
    {
        forward = 2 * path.span + path.half_turn - travel;
        height = -path.radius;
    }
    else
    {
        angle = 180 * (travel - 2 * path.span - path.half_turn) / path.half_turn;
        forward = -path.radius * sin(angle);
        height = -path.radius * cos(angle);
    }

    along = common_scripts\utility::vectorScale(path.forward, forward);
    across = common_scripts\utility::vectorScale(path.normal, height);
    return path.lower + along + across;
}

_follow_path(mover, path, speed)
{
    start = _nearest_distance(path, mover.origin);
    started_at = getTime();
    interval = 0.1;

    // Each short MoveTo is interpolated by the engine. Sampling the round
    // ends as well as the straight runs keeps the mover level through a turn.
    // The clock, in milliseconds, prevents rounding delays accumulating each lap.
    while (isDefined(mover))
    {
        seconds = (getTime() - started_at) / 1000.0;
        travel = start + speed * (seconds + interval);
        mover moveTo(_point_on_path(path, travel), interval);
        mover waittill("movedone");
    }
}`;
