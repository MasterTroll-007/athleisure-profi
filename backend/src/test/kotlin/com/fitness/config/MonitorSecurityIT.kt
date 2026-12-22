package com.fitness.config

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.testcontainers.junit.jupiter.Testcontainers

@SpringBootTest(properties = ["management.health.mail.enabled=false"])
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class MonitorSecurityIT {

    @Autowired private lateinit var mockMvc: MockMvc

    @Test
    fun `actuator internals are not public`() {
        mockMvc.perform(get("/api/monitor/env"))
            .andExpect(status().isUnauthorized())

        mockMvc.perform(get("/api/monitor/loggers"))
            .andExpect(status().isUnauthorized())
    }

    @Test
    fun `health is public and stats require authentication`() {
        mockMvc.perform(get("/api/monitor/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"))

        mockMvc.perform(get("/api/monitor/stats"))
            .andExpect(status().isUnauthorized())
    }

    @Test
    fun `monitor basic auth rejects malformed authorization header`() {
        mockMvc.perform(get("/api/monitor/stats").header("Authorization", "Basic !!!"))
            .andExpect(status().isUnauthorized())
    }
}
