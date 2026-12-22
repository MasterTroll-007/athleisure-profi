package com.fitness.controller.admin

import com.fitness.dto.*
import com.fitness.entity.CreditPackage
import com.fitness.entity.PackageHighlight
import com.fitness.mapper.CreditPackageMapper
import com.fitness.mapper.PaymentMapper
import com.fitness.repository.CreditPackageRepository
import com.fitness.repository.PaymentMonthSummary
import com.fitness.repository.StripePaymentRepository
import com.fitness.security.UserPrincipal
import com.fitness.util.pageRequest
import jakarta.validation.Valid
import org.springframework.data.domain.Sort
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.*
import java.util.*

@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
class AdminCreditPackageController(
    private val creditPackageRepository: CreditPackageRepository,
    private val stripePaymentRepository: StripePaymentRepository,
    private val creditPackageMapper: CreditPackageMapper,
    private val paymentMapper: PaymentMapper
) {
    @GetMapping("/packages")
    fun getPackages(@AuthenticationPrincipal principal: UserPrincipal): ResponseEntity<List<AdminCreditPackageDTO>> {
        val trainerId = UUID.fromString(principal.userId)
        val packages = creditPackageRepository.findByTrainerIdOrderBySortOrder(trainerId)
        return ResponseEntity.ok(creditPackageMapper.toAdminDTOBatch(packages, trainerId))
    }

    @GetMapping("/packages/{id}")
    fun getPackage(
        @AuthenticationPrincipal principal: UserPrincipal,
        @PathVariable id: String
    ): ResponseEntity<AdminCreditPackageDTO> {
        val trainerId = UUID.fromString(principal.userId)
        val pkg = creditPackageRepository.findById(UUID.fromString(id))
            .orElseThrow { NoSuchElementException("Package not found") }
        if (pkg.trainerId != trainerId) {
            throw AccessDeniedException("Access denied")
        }
        return ResponseEntity.ok(creditPackageMapper.toAdminDTO(pkg, trainerId))
    }

    @PostMapping("/packages")
    fun createPackage(
        @AuthenticationPrincipal principal: UserPrincipal,
        @Valid @RequestBody request: CreateCreditPackageRequest
    ): ResponseEntity<AdminCreditPackageDTO> {
        val trainerId = UUID.fromString(principal.userId)

        // If this package is marked as basic, unset basic on other packages
        if (request.isBasic) {
            val existingPackages = creditPackageRepository.findByTrainerIdOrderBySortOrder(trainerId)
            existingPackages.filter { it.isBasic }.forEach {
                creditPackageRepository.save(it.copy(isBasic = false))
            }
        }

        val highlightType = try {
            PackageHighlight.valueOf(request.highlightType)
        } catch (e: IllegalArgumentException) {
            throw IllegalArgumentException("Invalid highlight type: ${request.highlightType}. Valid values: ${PackageHighlight.entries.joinToString()}")
        }

        val pkg = CreditPackage(
            trainerId = trainerId,
            nameCs = request.nameCs,
            nameEn = request.nameEn,
            description = request.description,
            credits = request.credits,
            priceCzk = request.priceCzk,
            currency = request.currency,
            isActive = request.isActive,
            sortOrder = request.sortOrder,
            highlightType = highlightType,
            isBasic = request.isBasic
        )
        val saved = creditPackageRepository.save(pkg)
        return ResponseEntity.status(HttpStatus.CREATED).body(creditPackageMapper.toAdminDTO(saved, trainerId))
    }

    @RequestMapping(value = ["/packages/{id}"], method = [RequestMethod.PUT, RequestMethod.PATCH])
    fun updatePackage(
        @AuthenticationPrincipal principal: UserPrincipal,
        @PathVariable id: String,
        @Valid @RequestBody request: UpdateCreditPackageRequest
    ): ResponseEntity<AdminCreditPackageDTO> {
        val trainerId = UUID.fromString(principal.userId)
        val existing = creditPackageRepository.findById(UUID.fromString(id))
            .orElseThrow { NoSuchElementException("Package not found") }

        // Verify package belongs to this trainer
        if (existing.trainerId != trainerId) {
            throw AccessDeniedException("Access denied")
        }

        // If this package is being marked as basic, unset basic on other packages
        if (request.isBasic == true && !existing.isBasic) {
            val existingPackages = creditPackageRepository.findByTrainerIdOrderBySortOrder(trainerId)
            existingPackages.filter { it.isBasic && it.id != existing.id }.forEach {
                creditPackageRepository.save(it.copy(isBasic = false))
            }
        }

        val newHighlightType = request.highlightType?.let { ht ->
            try {
                PackageHighlight.valueOf(ht)
            } catch (e: IllegalArgumentException) {
                throw IllegalArgumentException("Invalid highlight type: $ht. Valid values: ${PackageHighlight.entries.joinToString()}")
            }
        } ?: existing.highlightType

        val updated = existing.copy(
            nameCs = request.nameCs ?: existing.nameCs,
            nameEn = request.nameEn ?: existing.nameEn,
            description = request.description ?: existing.description,
            credits = request.credits ?: existing.credits,
            priceCzk = request.priceCzk ?: existing.priceCzk,
            currency = request.currency ?: existing.currency,
            isActive = request.isActive ?: existing.isActive,
            sortOrder = request.sortOrder ?: existing.sortOrder,
            highlightType = newHighlightType,
            isBasic = request.isBasic ?: existing.isBasic
        )

        val saved = creditPackageRepository.save(updated)
        return ResponseEntity.ok(creditPackageMapper.toAdminDTO(saved, trainerId))
    }

    @DeleteMapping("/packages/{id}")
    fun deletePackage(
        @AuthenticationPrincipal principal: UserPrincipal,
        @PathVariable id: String
    ): ResponseEntity<Map<String, String>> {
        val trainerId = UUID.fromString(principal.userId)
        val uuid = UUID.fromString(id)
        val existing = creditPackageRepository.findById(uuid)
            .orElseThrow { NoSuchElementException("Package not found") }

        // Verify package belongs to this trainer
        if (existing.trainerId != trainerId) {
            throw AccessDeniedException("Access denied")
        }

        creditPackageRepository.deleteById(uuid)
        return ResponseEntity.ok(mapOf("message" to "Package deleted"))
    }

    @GetMapping("/payments/summary")
    fun paymentSummary(@AuthenticationPrincipal principal: UserPrincipal): List<PaymentMonthSummary> =
        stripePaymentRepository.monthlySummary(UUID.fromString(principal.userId))

    @GetMapping("/payments")
    fun getPayments(
        @AuthenticationPrincipal principal: UserPrincipal,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int
    ): ResponseEntity<PageDTO<AdminPaymentDTO>> {
        val payments = stripePaymentRepository
            .findByTrainerIdOrderByCreatedAtDesc(
                UUID.fromString(principal.userId),
                pageRequest(page, size, Sort.by("createdAt").descending())
            )
        return ResponseEntity.ok(PageDTO(
            content = paymentMapper.toAdminDTOBatch(payments.content),
            totalElements = payments.totalElements,
            totalPages = payments.totalPages,
            page = payments.number,
            size = payments.size,
            hasNext = payments.hasNext(),
            hasPrevious = payments.hasPrevious()
        ))
    }
}
