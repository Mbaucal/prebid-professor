/* Captured publisher layout excerpts; original main.js SHA256 e9400514b8ca4e0dd7120327a15412a05d81d26469f9335a1af87892c75b0cfc. */
(function(){
function resizebanners() {
        //console.log($("body").width());
        //console.log("test");
        //console.log($(".container").width());
        if ($(".navbar-dark").length > 0) {
            var banerwidth = $("body").width() - $(".navbar-dark").width();
        } else {
            if ($(".tip-header .tip-header-top .container").length > 0) {
                var banerwidth = $("body").width() - $(".tip-header .tip-header-top .container").width();
            }
        }

        var t = 486 - banerwidth / 2;
        //console.log(t);navbar-dark
        if (t > 0) {
            t = Math.abs(t) * -1;
        } else {
            t = Math.abs(t);
        }


        //console.log(t);
        window.setTimeout(function () {
            $(".banner-left").css('left', t + 'px').fadeIn();

            $(".banner-right").width(banerwidth / 2).fadeIn();

            $(".big-banner").css('display', 'block');

            $(".banner-left").css('width', 'auto');
        }, 300);
    }
function mainPosition() {
        let screen = $(window).width();
        if (screen < 992) {
            let headerHeight = $('header').outerHeight();
            $('main').css('margin-top', headerHeight + 'px');
            $('.header-bottom').css('margin-top', '0px');
            $('body').css('margin-top', '0px');
        } else {
            let headerTopHeight = $('.header-top').outerHeight();
            let headerBottomHeight = $('.header-bottom').outerHeight();
            let scrool = $(window).scrollTop();
            if (scrool > headerTopHeight) {
                $('.header-bottom').addClass('fixed-top');
                $('.subcategory-nav').addClass('fixed-top').css('top', headerBottomHeight + 'px');
                $('body').css('margin-top', (headerBottomHeight + 47) + 'px');
            } else {
                $('.header-bottom').removeClass('fixed-top');
                $('.subcategory-nav').removeClass('fixed-top').css('top', '0px');
                $('body').css('margin-top', '0px');
            }


        }
    }
window.__NOVOSTI_ORIGINAL_LAYOUT={initializeCarousel:function(){
if ($('.obituary-slider').length > 0) {
        $('.obituary-slider').owlCarousel({
            loop: false,
            nav: true,
            dots: false,
            navText: ['<span class="fa fa-play"></span>', '<span class="fa fa-play"></span>'],
            margin: 24,
            autoWidth: true
        });
    }
},resizeBranding:resizebanners,positionPage:mainPosition,pruneInitialCopies:function(){
if ($(window).width() < 992) {
        $('.desktop-bnr').remove();
    } else {
        $('.mobile-bnr').remove();
    }
}};
})();
