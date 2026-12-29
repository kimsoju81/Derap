package com.derap.navigation.car

import android.content.Intent
import androidx.car.app.CarContext
import androidx.car.app.CarAppService
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarColor
import androidx.car.app.model.Distance
import androidx.car.app.model.Template
import androidx.car.app.navigation.NavigationManager
import androidx.car.app.navigation.NavigationManagerCallback
import androidx.car.app.navigation.model.Maneuver
import androidx.car.app.navigation.model.NavigationTemplate
import androidx.car.app.navigation.model.RoutingInfo
import androidx.car.app.navigation.model.Step
import androidx.car.app.navigation.model.TravelEstimate
import androidx.car.app.validation.HostValidator
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

/**
 * Implementasi `CarAppService` menggunakan:
 * - `androidx.car.app:app:1.4.0`
 * - `androidx.car.app:app-projected:1.4.0`
 */
class DerapCarAppService : CarAppService() {
    override fun createHostValidator(): HostValidator {
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    }

    override fun onCreateSession(): Session {
        return DerapCarSession()
    }
}

class DerapCarSession : Session() {
    override fun onCreateScreen(intent: Intent): Screen {
        return DerapNavigationScreen(carContext)
    }
}

class DerapNavigationScreen(carContext: CarContext) : Screen(carContext) {
    private val navigationManager: NavigationManager =
        carContext.getCarService(NavigationManager::class.java)

    @Volatile
    private var isNavigating: Boolean = false

    @Volatile
    private var currentRoad: String = "Jalan Semasa"

    @Volatile
    private var instruction: String = "Sedia untuk memulakan navigasi Derap"

    @Volatile
    private var distanceToTurnMeters: Int = 0

    @Volatile
    private var remainingDistanceMeters: Int = 0

    @Volatile
    private var remainingDurationSeconds: Long = 0L

    init {
        navigationManager.setNavigationManagerCallback(
            object : NavigationManagerCallback {
                override fun onStopNavigation() {
                    isNavigating = false
                    invalidate()
                }

                override fun onAutoDriveEnabled() {
                    // Sokongan simulasi pandu uji Android Auto Desktop Head Unit (DHU)
                }
            }
        )
    }

    fun updateFromWebTelemetry(
        navigating: Boolean,
        roadName: String,
        instructionText: String,
        distTurnMeters: Int,
        remDistMeters: Int,
        remDurSeconds: Long
    ) {
        if (navigating && !isNavigating) {
            navigationManager.navigationStarted()
        } else if (!navigating && isNavigating) {
            navigationManager.navigationEnded()
        }
        isNavigating = navigating
        currentRoad = roadName
        instruction = instructionText
        distanceToTurnMeters = distTurnMeters
        remainingDistanceMeters = remDistMeters
        remainingDurationSeconds = remDurSeconds
        invalidate()
    }

    override fun onGetTemplate(): Template {
        val actionStrip = ActionStrip.Builder()
            .addAction(
                Action.Builder()
                    .setTitle(if (isNavigating) "Henti" else "Destinasi")
                    .setOnClickListener {
                        if (isNavigating) {
                            navigationManager.navigationEnded()
                            isNavigating = false
                            invalidate()
                        }
                    }
                    .build()
            )
            .build()

        val builder = NavigationTemplate.Builder()
            .setActionStrip(actionStrip)
            .setBackgroundColor(CarColor.SECONDARY)

        if (isNavigating) {
            val maneuver = Maneuver.Builder(Maneuver.TYPE_STRAIGHT).build()
            val currentStep = Step.Builder(instruction)
                .setManeuver(maneuver)
                .setRoad(currentRoad)
                .build()

            val stepDistance = if (distanceToTurnMeters >= 1000) {
                Distance.create(distanceToTurnMeters / 1000.0, Distance.UNIT_KILOMETERS)
            } else {
                Distance.create(distanceToTurnMeters.toDouble(), Distance.UNIT_METERS)
            }

            val routingInfo = RoutingInfo.Builder()
                .setCurrentStep(currentStep, stepDistance)
                .build()

            val destDistance = Distance.create(
                (remainingDistanceMeters / 1000.0).coerceAtLeast(0.1),
                Distance.UNIT_KILOMETERS
            )
            val arrivalTime = ZonedDateTime.now().plusSeconds(remainingDurationSeconds)
            val travelEstimate = TravelEstimate.Builder(destDistance, arrivalTime)
                .setRemainingTimeSeconds(TimeUnit.SECONDS.toSeconds(remainingDurationSeconds))
                .build()

            builder
                .setNavigationInfo(routingInfo)
                .setDestinationTravelEstimate(travelEstimate)
        }

        return builder.build()
    }
}
