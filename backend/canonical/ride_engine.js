const repository =
    require("./ride_repository");

const push =
    require("../services/push_service");

const marketplaceWebhook =
    require("../services/marketplace_webhook_service");

const elosEvents =
    require("../services/elos_event_service");

const STATES =
    Object.freeze({

        REQUESTED:
            "REQUESTED",

        MATCHING:
            "MATCHING",

        DRIVER_ASSIGNED:
            "DRIVER_ASSIGNED",

        DRIVER_ARRIVED:
            "DRIVER_ARRIVED",

        PICKED_UP:
            "PICKED_UP",

        STARTED:
            "STARTED",

        COMPLETED:
            "COMPLETED",

        CANCELLED:
            "CANCELLED"

    });

const TRANSITIONS = {

    REQUESTED: [
        "MATCHING",
        "CANCELLED"
    ],

    MATCHING: [
        "DRIVER_ASSIGNED",
        "CANCELLED"
    ],

    DRIVER_ASSIGNED: [
        "DRIVER_ARRIVED",
        "CANCELLED"
    ],

    DRIVER_ARRIVED: [
        "PICKED_UP",
        "CANCELLED"
    ],

    PICKED_UP: [
        "STARTED",
        "CANCELLED"
    ],

    STARTED: [
        "COMPLETED",
        "CANCELLED"
    ],

    COMPLETED: [],

    CANCELLED: []

};

async function createRide(
    data
) {

    const paymentMethod = data.paymentMethod || "cash";
    if (!["cash", "mobile_money"].includes(paymentMethod)) throw new Error("Payment method is not enabled yet");

    const ride = {

        id:
            data.id ||
            "RIDE-" +
            Date.now() + "-" +
            require("crypto").randomBytes(3).toString("hex"),

        pickup:
            data.pickup ||
            "",

        dropoff:
            data.dropoff ||
            data.destination ||
            "",

        vehicle:
            data.vehicle ||
            "standard",

        fare:
            Number(
                data.fare
            ) ||
            20,

        distanceKm:
            Number(
                data.distanceKm
            ) ||
            0,

        wallet:
            data.wallet ||
            null,

        notes:
            data.notes ||
            "",

        // Cash and mobile money are the only enabled methods. Neither
        // is verified by CabLink; no payment processor or receipt-confirmation
        // workflow is connected yet.
        paymentMethod,
        paymentStatus: "UNVERIFIED",
        paymentReference: null,
        paymentVerifiedAt: null,
        paymentVerifiedBy: null,

        // Multi-stop support. Previously the "Add stop" UI adjusted
        // the displayed fare but never sent stops to the backend at
        // all — the driver had no way to know they existed.
        stops:
            Array.isArray(data.stops)
                ? data.stops.filter(s => typeof s === "string" && s.trim()).slice(0, 3)
                : [],

        source:
            data.source ||
            "app",

        taskType:
            data.taskType ||
            "passenger",

        externalRef:
            data.externalRef ||
            null,

        passenger:
            data.passenger ||
            null,

        passengerName:
            data.passengerName ||
            null,
        customerPhone:
            data.customerPhone ||
            null,

        driverId:
            null,

        driverName:
            null,

        passengerAccountId:
            data.passengerAccountId ||
            null,

        driverAccountId:
            null,

        status:
            STATES.REQUESTED,

        createdAt:
            new Date()
                .toISOString(),

        updatedAt:
            new Date()
                .toISOString()

    };

return repository.create(
        ride
    ).then(createdRide => {

        // Fire-and-forget: notify any subscribed online drivers that a
        // ride is available. A push failure here should never block or
        // fail the ride creation itself.
        push.sendToOnlineDrivers({
            title: "🚕 New ride request",
            body: `${createdRide.pickup} → ${createdRide.dropoff} · P${createdRide.fare}`,
            tag: "cablink-ride-" + createdRide.id,
            data: { rideId: createdRide.id, type: "NEW_RIDE" }
        }).catch(() => {});

        return createdRide;

    });

}

async function getRide(
    id
) {

    return repository.findById(
        id
    );

}

async function getAllRides() {

    return repository.all();

}

function canTransition(
    from,
    to
) {

    if (
        !STATES[to]
    ) {

        return false;

    }

    return Boolean(

        TRANSITIONS[from] &&

        TRANSITIONS[from]
            .includes(to)

    );

}

async function acceptRide(
    id,
    driverId,
    driverName
) {

    return repository.accept(
        id,
        driverId,
        driverName
    ).then(result => {

        if (result && result.ride && result.ride.passenger) {

            push.sendToAccount(result.ride.passenger, {
                title: "🚗 Driver assigned!",
                body: `${driverName || "A driver"} is on the way`,
                tag: "cablink-ride-" + id,
                data: { rideId: id, type: "DRIVER_ASSIGNED" }
            }).catch(() => {});

        }

        return result;

    });

}



async function attachDriverAccount(
    id,
    accountId
) {

    if (!accountId) {
        return null;
    }

    return repository.update(
        id,
        { driverAccountId: accountId }
    );

}

// Attaches a compact snapshot of the accepting driver's real,
// admin-verified vehicle (see vehicle_service.js::toRideSnapshot) onto
// the ride record, so the passenger sees what they're actually
// getting into — not just the ride "type" they originally picked,
// which was always just their own selection, disconnected from
// whichever driver actually ends up accepting.
async function attachDriverVehicle(
    id,
    vehicleSnapshot
) {

    if (!vehicleSnapshot) {
        return null;
    }

    return repository.update(
        id,
        { assignedVehicle: vehicleSnapshot }
    );

}

// Ratings were previously entirely client-side — submitRating() in
// the frontend updated a local array and showed a success toast,
// but the driver never actually received the feedback and nothing
// was ever stored. This makes a rating a real field on the ride
// record: only allowed once, and only after the ride is COMPLETED.
async function rateRide(id, rating, comment) {
    const ride = await repository.findById(id);
    if (!ride) return { success: false, code: "NOT_FOUND", error: "Ride not found" };
    if (ride.status !== STATES.COMPLETED) return { success: false, code: "NOT_COMPLETED", error: "Ride must be completed before it can be rated" };
    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) return { success: false, code: "INVALID_RATING", error: "Rating must be a whole number from 1 to 5" };
    if (comment !== undefined && comment !== null && (typeof comment !== "string" || comment.length > 1000)) return { success: false, code: "INVALID_COMMENT", error: "Rating comment must be text of 1,000 characters or fewer" };
    const claimed = await repository.claimRating(id, { rating: numericRating, ratingComment: comment ? comment.trim() : null, ratedAt: new Date().toISOString() });
    if (claimed.applied) return { success: true, ride: claimed.ride };
    if (claimed.reason === "NOT_FOUND") return { success: false, code: "NOT_FOUND", error: "Ride not found" };
    if (claimed.reason === "NOT_COMPLETED") return { success: false, code: "NOT_COMPLETED", error: "Ride must be completed before it can be rated" };
    return { success: false, code: "ALREADY_RATED", error: "This ride has already been rated" };
}

async function transition(
    id,
    nextState,
    metadata = {}
) {

    const ride =
        await repository.findById(
            id
        );

    if (!ride) {

        return {

            success:
                false,

            error:
                "Ride not found"

        };

    }

    if (
        !canTransition(
            ride.status,
            nextState
        )
    ) {

        return {

            success:
                false,

            error:
                "Invalid ride transition: " +
                ride.status +
                " → " +
                nextState

        };

    }

    const changes = {

        status:
            nextState

    };

    if (
        metadata.driverId !==
        undefined
    ) {

        changes.driverId =
            metadata.driverId;

    }

    if (
        metadata.driverName !==
        undefined
    ) {

        changes.driverName =
            metadata.driverName;

    }

    if (
        metadata.rating !==
        undefined
    ) {

        changes.rating =
            metadata.rating;

    }

    if (
        metadata.comment !==
        undefined
    ) {

        changes.comment =
            metadata.comment;

    }

    if (
        nextState ===
        STATES.COMPLETED
    ) {

        changes.completedAt =
            new Date()
                .toISOString();
        // Snapshot the split at completion so later tariff changes never
        // rewrite what a driver already owes or earned.
        const split = require("../pricing/fare").splitFare(ride.fare, ride.taskType);
        changes.platformFee = split.platformFee;
        changes.driverEarns = split.driverEarns;

    }

    const updated =
        await repository.update(
            id,
            changes
        );

    if (updated) {
        const rideId = updated.id;
        const tell = (accountId, title, body, type) => accountId && push.sendToAccount(accountId, {
            title, body, tag: "cablink-ride-" + rideId, data: { rideId, type }
        }).catch(() => {});
        const driverAcct = updated.driverAccountId || updated.driverId;
        if (nextState === STATES.DRIVER_ARRIVED) tell(updated.passenger, "Your driver has arrived", (updated.driverName || "Your driver") + " is waiting for you", "DRIVER_ARRIVED");
        if (nextState === STATES.COMPLETED) tell(updated.passenger, "Trip complete", "Please rate your trip", "COMPLETED");
        if (nextState === STATES.CANCELLED) {
            tell(updated.passenger, "Ride cancelled", "This ride was cancelled", "CANCELLED");
            tell(driverAcct, "Ride cancelled", "The passenger cancelled this ride", "CANCELLED");
        }
    }

    if (
        updated &&
        nextState === STATES.COMPLETED
    ) {
        // Fire-and-forget: never let a Digital Mall outage affect
        // a real riders completion response. See
        // marketplace_webhook_service.js for details.
        marketplaceWebhook
            .notifyTaskCompleted(updated)
            .catch(() => {});

        // Same fire-and-forget contract as the marketplace webhook above —
        // never let ELOS affect a real ride completion response.
        elosEvents
            .notifyRideCompleted(updated)
            .catch(() => {});
    }

    return {

        success:
            Boolean(
                updated
            ),

        ride:
            updated

    };

}

function persistenceStatus() {

    return repository.status();

}

async function updateRide(id, changes) {
    return repository.update(id, changes);
}

module.exports = {
    updateRide,
    attachDriverAccount,
    attachDriverVehicle,

    rateRide,

    STATES,

    TRANSITIONS,

    createRide,

    getRide,

    getAllRides,

    transition,

    canTransition,

    acceptRide,

    persistenceStatus

};
