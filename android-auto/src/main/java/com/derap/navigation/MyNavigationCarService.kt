package com.derap.navigation

import androidx.car.app.CarAppService
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator
import com.derap.navigation.car.DerapCarSession

/**
 * Servis utama untuk paparan di skrin kereta Android Auto (`MyNavigationCarService`).
 * Menggunakan `androidx.car.app:app:1.4.0` dan `androidx.car.app:app-projected:1.4.0`.
 */
class MyNavigationCarService : CarAppService() {
    override fun createHostValidator(): HostValidator {
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    }

    override fun onCreateSession(): Session {
        return DerapCarSession()
    }
}
